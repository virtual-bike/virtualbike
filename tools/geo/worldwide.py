"""Build a route corridor from public map tiles or just the supplied track."""

import math
from collections import Counter, defaultdict

import numpy as np
import shapely as shp
from geometry import (
    SIZE,
    STEP,
    WIDTH,
    add_features,
    bridge_spans,
    parts,
    ring,
    road_names,
    road_network,
    save_manifest,
)
from global_tiles import COVER, Frame, Tiles
from pyproj import Geod
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.spatial import cKDTree
from sources import write_json


def prepare(points, start, length, loop):
    """Clip in geodesic distance, resample in metres, preserve supplied heights."""
    if not 2 <= len(points) <= 150000:
        raise ValueError("Expected 2–150,000 GPS points.")
    ll = np.array([p[:2] for p in points], dtype=float)
    if not np.isfinite(ll).all() or (np.abs(ll) > [180, 90]).any():
        raise ValueError("Expected WGS84 longitude and latitude.")
    h = np.array([p[2] if len(p) > 2 else None for p in points], dtype=float)
    if np.isinf(h).any() or np.any(np.abs(h[np.isfinite(h)]) > 12000):
        raise ValueError("Invalid track elevations.")
    geod = Geod(ellps="WGS84")
    runs = geod.inv(*ll[:-1].T, *ll[1:].T)[2]
    s = np.r_[0, np.cumsum(runs)]
    end = s[-1] if length is None else start + length
    if not (0 <= start < end <= s[-1] + 0.01):
        raise ValueError(f"Segment outside track length ({s[-1] / 1000:.3f} km).")
    end = min(end, s[-1])
    if end - start < 20 or end - start > 2e6:
        raise ValueError("Choose a route between 20 m and 2000 km.")
    if np.any((runs > 3000) & (s[1:] > start) & (s[:-1] < end)):
        raise ValueError("Repair GPS gaps larger than 3 km.")
    if loop and (len(ll) < 4 or geod.inv(*ll[0], *ll[-1])[2] > 10):
        raise ValueError(
            "A loop must end within 10 m of its start. Use build.py for an open route."
        )
    keep = np.r_[True, runs > 0.01]
    s, ll, h = s[keep], ll[keep], h[keep]
    if len(s) < 2:
        raise ValueError("Insufficient distinct track points.")
    first = max(0, np.searchsorted(s, start, side="right") - 1)
    last = min(len(s), np.searchsorted(s, end) + 1)
    s, ll, h = s[first:last], ll[first:last], h[first:last]
    if len(s) < 2:
        raise ValueError("Insufficient points in segment.")
    frame = Frame(*ll[0])
    xy = np.column_stack(frame.project(*ll.T))
    offset = np.array([np.interp(start, s, v) for v in xy.T])
    frame = Frame(*frame.geographic(*offset))
    xy = np.column_stack(frame.project(*ll.T))
    d = np.linspace(start, end, min(149999, math.ceil((end - start) / 2) + 1))
    coords = np.column_stack([np.interp(d, s, v) for v in xy.T])
    valid = np.isfinite(h)
    profile = np.interp(d, s[valid], h[valid]) if valid.sum() >= 2 else None
    if loop:
        coords[-1] = coords[0]
    mode = "wrap" if loop else "nearest"

    def smooth(a):
        result = gaussian_filter1d(a[:-1] if loop else a, 2, axis=0, mode=mode)
        if loop:
            return np.vstack((result, result[0]))
        result[[0, -1]] = a[[0, -1]]
        return result

    xy = smooth(coords)
    lon, lat = frame.geographic(*xy.T)
    dist = np.r_[0, np.cumsum(geod.inv(lon[:-1], lat[:-1], lon[1:], lat[1:])[2])]
    if dist[-1] < 10:
        raise ValueError("Route is too short after smoothing.")
    # Resample again after rounding corners so an acute turn cannot create
    # zero-length samples or compress an elevation change into a single point.
    run = np.linspace(0, dist[-1], len(dist))
    line = np.column_stack([np.interp(run, dist, v) for v in xy.T])
    if profile is not None:
        profile = np.interp(run, dist, profile)
    return frame, run, line, profile


def corridor(line):
    """Walk the line rather than scanning a bounding rectangle across a region."""
    blocks = defaultdict(list)
    cells = set()
    for i, j in sorted(set(map(tuple, np.floor(line / SIZE).astype(int)))):
        for a in range(i - 1, i + 2):
            for b in range(j - 1, j + 2):
                key = (int(a) * SIZE, int(b) * SIZE)
                if key in cells:
                    continue
                cells.add(key)
                if len(cells) > 10000:
                    raise ValueError(
                        "More than 10,000 terrain tiles. Split the route into stages."
                    )
                blocks[int(a) // 4, int(b) // 4].append(key)
    return blocks


def road_profile(run, line, profile, tiles, elevation, loop):
    use_track = elevation == "track" or (elevation == "auto" and profile is not None)
    if use_track and profile is None:
        raise ValueError("Track elevations missing. Use --elevation dem with the global provider.")
    if use_track:
        raw, datum = profile, "Source track (vertical datum unspecified)"
    elif tiles:
        raw, datum = tiles.heights(*line.T), "Mapzen Terrain Tiles"
    elif elevation == "dem":
        raise ValueError("--elevation dem requires the global provider.")
    else:
        raw, datum = np.zeros(len(run)), "Flat approximation (no elevations)"
    mode = "wrap" if loop else "nearest"
    raw = raw[:-1] if loop else raw
    y = gaussian_filter1d(median_filter(raw, 5, mode=mode), max(0.5, 12 / run[1]), mode=mode)
    if loop:
        y = np.r_[y, y[0]]
    samples = np.column_stack((run, line[:, 0], y, line[:, 1])).round(3)
    grades = 100 * np.diff(samples[:, 2]) / np.diff(samples[:, 0])
    if not np.isfinite(samples).all() or abs(grades).max() > 40:
        raise ValueError("Check elevations and bridge decks. Unexpected grade above 40%.")
    print(
        f"{datum}, {run[-1]:.1f} m horizontal, {np.maximum(np.diff(y), 0).sum():.1f} m gain, grades {grades.min():.1f} to {grades.max():.1f}%"
    )
    return samples, datum


def relief(line, samples, tiles):
    # Blend height offsets across nearby road anchors. A GPS vertical datum
    # shift must not appear as a cliff at the shoulder.
    anchors = line[::8]
    tree = cKDTree(anchors)
    shifts = samples[::8, 2].copy()
    if tiles:
        shifts -= tiles.heights(*anchors.T)

    def sample(x, z):
        distance, index = tree.query(
            np.column_stack((x.ravel(), z.ravel())), k=min(8, len(anchors))
        )
        w = 1 / (625 + distance**2) ** 2
        bias = np.sum(w * shifts[index], axis=1) / np.sum(w, axis=1)
        h = bias.reshape(x.shape)
        if tiles:
            h += tiles.heights(x, z)
        return h

    return sample


def terrain(key, sample, polygons, water, latitude):
    x, z = key
    axis = np.arange(0, SIZE + 1, STEP)
    X, Z = np.meshgrid(x + axis, z + axis)
    h = sample(X, Z)
    box = shp.box(x, z, x + SIZE, z + SIZE)
    mask = np.zeros(X.shape, dtype=np.uint8)
    for kind, poly in polygons:
        if not poly.intersects(box):
            continue
        inside = shp.intersects_xy(poly, X, Z)
        mask[inside] = np.maximum(mask[inside], COVER[kind])
    mask[shp.intersects_xy(water, X, Z)] = 8
    wet = [ring(p) for p in parts(water.intersection(box), shp.Polygon) if p.area >= 1]
    rng = np.random.default_rng([x % 2**32, z % 2**32])
    density = np.array([0.038, 0.018, 0.04, 0.002, 0.26, 0, 0, 0, 0])[mask]
    rows, cols = np.where(rng.random((len(axis) - 1, len(axis) - 1)) < density[:-1, :-1])
    trees = []
    for a, b in zip(rows, cols):
        cold = abs(latitude) + max(0, h[a, b]) / 90
        forest = mask[a, b] == 4
        if not forest and cold > 72:
            continue
        kind = (
            "conifer"
            if rng.random() < min(0.92, max(0, (cold - 27) / 48) * (1 if forest else 0.4))
            else "deciduous"
        )
        u, v = (rng.random(2) * (STEP - 0.01)).round(2)
        trees.append(
            [
                float(X[a, b] + u),
                float(Z[a, b] + v),
                round(rng.uniform(7, 20) if forest else rng.uniform(4, 12), 1),
                kind,
            ]
        )
    return {
        "x": x,
        "z": z,
        "step": STEP,
        "cols": len(axis),
        "rows": len(axis),
        "heights": h.round(2).ravel().tolist(),
        "cover": mask.ravel().tolist(),
        "water": wet,
        "trees": [],
        "streets": [],
        "buildings": [],
    }, trees


def build_world(db, points, output, name, source, *, loop, start, length, track_only, elevation):
    frame, run, line, profile = prepare(points, start, length, loop)
    blocks = corridor(line)
    tiles = None if track_only else Tiles(db, frame)
    samples, datum = road_profile(run, line, profile, tiles, elevation, loop)
    sample = relief(line, samples, tiles)
    road = shp.LineString(line)
    shoulder = road.simplify(0.15).buffer(WIDTH / 2 + 2)
    refs, named, bridges, paths = [], [], [], []
    totals = Counter()
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    for idx, ((a, b), cells) in enumerate(blocks.items(), 1):
        if idx == 1 or idx % 10 == 0:
            print(f"Building block {idx}/{len(blocks)}", flush=True)
        bounds = (a * 4 * SIZE, b * 4 * SIZE, (a + 1) * 4 * SIZE, (b + 1) * 4 * SIZE)
        footprints, streets, polygons, wet = [], [], [], []
        for kind, p, geom in tiles.features(bounds) if tiles else ():
            if kind == "building":
                height = float(p.get("render_height") or 0)
                footprints.append((geom, height if 2.5 <= height <= 500 else None))
            elif kind == "water":
                wet.append(geom)
            elif kind == "transportation_name":
                if p.get("name") and road.distance(geom) < 12:
                    named.append((str(p["name"]), geom))
            elif kind == "transportation":
                if p.get("class") in {
                    "motorway",
                    "trunk",
                    "primary",
                    "secondary",
                    "tertiary",
                    "minor",
                    "service",
                    "residential",
                }:
                    streets.append(geom)
                if p.get("brunnel") == "bridge":
                    bridges.append(geom)
                if p.get("subclass") == "cycleway":
                    paths.append(geom)
            else:
                polygons.append((kind, geom))
        water = shp.union_all(wet)
        shp.prepare(water)
        group, canopy = {}, []
        for key in cells:
            group[key], trees = terrain(key, sample, polygons, water, frame.lat)
            canopy.extend(trees)
        add_features(
            group,
            shoulder.intersection(shp.box(*bounds).buffer(20)),
            water,
            footprints,
            streets,
            canopy,
        )
        for (x, z), data in group.items():
            path = f"terrain/{len(refs)}.json"
            write_json(output / path, data)
            refs.append(
                {"path": path, "positionM": [x + SIZE // 2, 0, z + SIZE // 2], "radiusM": 300}
            )
            totals.update({k: len(data[k]) for k in ("buildings", "trees", "water", "streets")})
    network = road_network(samples, paths, loop=loop)
    write_json(output / "roads.json", network)
    credits = [
        {
            "author": "Route author",
            "source": source,
            "files": ["roads.json", "world.json"],
            "license": "Local build. Obtain permission before redistribution.",
        }
    ]
    attribution = "Track-based terrain and estimated vegetation"
    if tiles:
        attribution = (
            "OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors · Mapzen Terrain Tiles"
        )
        credits.extend(
            [
                {
                    "author": "OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors",
                    "license": "ODbL 1.0. Review source terms before redistribution.",
                    "source": "https://www.openstreetmap.org/copyright",
                    "datasets": [tiles.template],
                    "files": ["world.json", "roads.json", "terrain/*"],
                },
                {
                    "author": "Mapzen Terrain Tiles",
                    "license": "Regional sources and terms vary",
                    "source": "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
                    "files": ["roads.json", "terrain/*"],
                },
            ]
        )
    spans = bridge_spans(samples, np.asarray(bridges, dtype=object))
    save_manifest(
        output,
        name,
        frame.lon,
        frame.lat,
        refs,
        -12000,
        road_names(samples, named),
        credits,
        attribution,
        spans,
        network["edges"],
        datum=datum,
        mapped_water=bool(tiles),
    )
    print(output, len(refs), "tiles,", len(spans), "bridges", dict(totals))

"""Build the Lake Washington Loop with bounded terrain and vegetation batches."""

import argparse
import itertools
import math
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import shapely as shp
from build import (
    SIZE,
    WIDTH,
    add_features,
    geographic_credits,
    heights,
    polygon,
    road_names,
    save_manifest,
    terrain,
)
from osm import COPYRIGHT, CREDIT, cached_extract, osm_features
from pyproj import Transformer
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, median_filter
from sources import CRS, TREE, WATER, Sources, write_json

ROUTE = 42329875
LAKES = {"Lake Washington", "Lake Union", "Mercer Slough", "Sammamish River"}


def envelope(rectangles):
    a, b, c, d = zip(*rectangles)
    return min(a), min(b), max(c), max(d)


def project_route(points):
    raw = np.array([pt[:2] for pt in points], dtype=float)
    if not (3 <= len(raw) <= 150000 and np.all((raw > [-122.47, 47.39]) & (raw < [-122, 47.84]))):
        raise ValueError("Expected a track in the Seattle area.")
    xy = np.column_stack(Transformer.from_crs(4326, CRS, always_xy=True).transform(*raw.T))
    if np.max(np.linalg.norm(np.diff(xy, axis=0), axis=1)) > 500:
        raise ValueError("Repair GPS gaps larger than 500 m.")
    if np.linalg.norm(xy[0] - xy[-1]) > 10:
        raise ValueError("Expected a loop ending within 10 m of the start.")

    return shp.LineString(xy), np.floor(xy[0]).astype(int)


def corridor(track, origin):
    """Group 320 m cells in 4x4 blocks. Each block uses its own cropped UTM window."""
    area = track.buffer(360)
    shp.prepare(area)
    x0, y0, x1, y1 = track.bounds
    e, n = map(int, origin)
    cells = defaultdict(list)
    for i in range(int((x0 - e) // SIZE) - 3, int((x1 - e) // SIZE) + 4):
        for j in range(int((n - y1) // SIZE) - 3, int((n - y0) // SIZE) + 4):
            x, z = i * SIZE, j * SIZE
            box = e + x, n - z - SIZE, e + x + SIZE, n - z
            if area.intersects(shp.box(*box)):
                cells[i // 4, j // 4].append((x, z, box))
    return [
        (envelope(box for _, _, box in group), [(x, z) for x, z, _ in group])
        for group in cells.values()
    ]


def dem_window(box):
    # A shared pixel on both sides of each boundary makes bilinear samples exact.
    a, b, c, d = box
    return a - 1, b - 1, c + 1, d + 1


def local(box, origin):
    a, b, c, d = box
    e, n = map(int, origin)
    return a - e, n - d, c - e, n - b


def repair_profile(distance, raw, level):
    """Approximate bridge decks over voids in the bare-earth ground model."""
    if not np.isfinite(raw).all():
        raise ValueError("Road leaves the available DEM.")
    y = median_filter(raw, 5, mode="nearest")
    # A steep drop and immediate recovery frequently indicates a bridge, tunnel
    # or a cycleway on a retaining wall. Interpolate only the affected intervals.
    slope = np.gradient(gaussian_filter1d(y, 2, mode="nearest"), distance)
    bad = (np.abs(slope) > 0.185) | (y < level + 1.1)
    bad = maximum_filter1d(bad, size=25)
    if bad.mean() > 0.1 or bad[0] or bad[-1]:
        raise ValueError("Insufficient reliable elevation anchors along route.")
    y = np.interp(distance, distance[~bad], y[~bad])
    filtered = gaussian_filter1d(y, 6, mode="wrap")
    filtered[-1] = filtered[0]
    return filtered, bad


def close_lap(xy):
    """Trim a short out-and-back lead-in at the lap boundary."""
    offset = max(0, len(xy) - 20)
    starts = np.flatnonzero(np.linalg.norm(xy[:20] - xy[0], axis=1) < 20)
    for i in starts[::-1]:
        end = np.flatnonzero(np.linalg.norm(xy[-20:] - xy[i], axis=1) < 0.2)
        if end.size and offset + end[-1] > i + 2:
            return np.vstack((xy[i : offset + end[-1]], xy[i]))
    return np.vstack((xy, xy[0]))


def bridge_spans(samples, bridges):
    """Retain only bridge centerlines that run in the rider's direction."""
    xy = samples[:, [1, 3]]
    riding = np.r_[0, np.cumsum(np.hypot(np.diff(samples[:, 0]), np.diff(samples[:, 2])))]
    points = shp.points(xy)
    crossing, hits = shp.STRtree(points).query(bridges, predicate="dwithin", distance=5.0)
    lines = bridges[crossing]
    pos = shp.line_locate_point(lines, points[hits])
    before = shp.get_coordinates(shp.line_interpolate_point(lines, np.maximum(0, pos - 2)))
    after = shp.get_coordinates(shp.line_interpolate_point(lines, pos + 2))
    a = after - before
    b = np.gradient(xy, axis=0)[hits]
    aligned = np.abs((a * b).sum(axis=1)) > 0.82 * np.linalg.norm(a, axis=1) * np.linalg.norm(
        b, axis=1
    )
    valid = np.unique(hits[aligned])
    if len(valid) == 0:
        return []
    spans = []
    for span in np.split(valid, np.flatnonzero(np.diff(valid) > 4) + 1):
        if len(span) >= 5:
            spans.append(
                {
                    "startM": round(float(riding[span[0]]), 1),
                    "endM": round(float(riding[span[-1]]), 1),
                }
            )
    return spans


def course(db, track, origin, windows, lake):
    xy = close_lap(np.asarray(track.coords))
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xy, axis=0), axis=1))]
    d = np.linspace(0, s[-1], math.ceil(s[-1] / 2) + 1)
    # Smooth the seam alongside all other corners on the lap.
    points = np.column_stack([np.interp(d, s, axis) for axis in xy.T])
    line = gaussian_filter1d(points[:-1], 2, mode="wrap", axis=0)
    line = np.vstack((line, line[0]))
    # Re-sample after rounding corners so the vertical filter always covers 12 m.
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    d = np.linspace(0, s[-1], math.ceil(s[-1] / 2) + 1)
    x, z = [np.interp(d, s, axis) for axis in ((line - origin) * [1, -1]).T]
    raw = np.full_like(x, np.nan)
    water = Counter()
    for box, _ in windows:
        window = dem_window(box)
        bounds = local(window, origin)
        dem = db.dem(window)
        left, top, right, bottom = local(box, origin)
        mask = (x >= left) & (x < right) & (z >= top) & (z < bottom)
        if mask.any():
            raw[mask] = heights(dem, bounds, x[mask], z[mask])
        xx, zz = np.meshgrid(np.arange(left, right, 24), np.arange(top, bottom, 24))
        wet = shp.contains_xy(lake, xx, zz)
        if wet.any():
            water.update(heights(dem, bounds, xx[wet], zz[wet]).round(2))
    if not water:
        raise ValueError("Missing lake polygon or water elevation samples.")
    level = float(water.most_common(1)[0][0])
    y, corrected = repair_profile(d, raw, level)
    samples = np.column_stack([d, x, y, z]).round(3)
    grade = np.diff(samples[:, 2]) / np.diff(samples[:, 0]) * 100
    if np.max(abs(grade)) > 20:
        raise ValueError("Inspect unexpected grades exceeding 20%.")
    print(
        f"{d[-1]:.1f} m horizontal, {np.maximum(np.diff(y), 0).sum():.1f} m gain, "
        f"grade {grade.min():.1f} to {grade.max():.1f}%, "
        f"{corrected.mean():.1%} interpolated profile, lake {level:.2f} m"
    )
    return samples, level


def fetch(db, windows):
    def warm(box):
        db.dem(dem_window(box))
        # ArcGIS paginates these queries. Cache every page before generating any output.
        for _ in db.trees(box):
            pass

    # Cache the common index once before concurrent requests hit its cache file.
    db.request(TREE, f="json")
    with ThreadPoolExecutor(max_workers=4) as pool:
        for _ in pool.map(warm, [box for box, _ in windows]):
            pass
    cached_extract(db)


TRAILS = {
    "Arboretum Sewer Trestle",
    "Arboretum Loop Trail",
    "Eastrail",
    "Lake Washington Trail",
    "Burke-Gilman Trail",
}


def road_network(samples, named):
    """Split only sustained trail matches. Never move or resample a road vertex."""
    paths = [line for name, line in named if name in TRAILS]
    points = shp.points(samples[:, [1, 3]])
    hits, _ = shp.STRtree(paths).query_nearest(points, max_distance=7.5, all_matches=False)
    widths = np.full(len(samples) - 1, WIDTH)
    for run in np.split(hits, np.flatnonzero(np.diff(hits) > 45) + 1):
        # Ignore isolated street crossings. Bridge brief gaps between named trail sections.
        if len(run) < 60:
            continue
        widths[run[0] : run[-1]] = 3.4
    # Four two-meter samples on each side soften the visual transition.
    smooth = np.convolve(np.pad(widths, (4, 4), mode="edge"), np.ones(9) / 9, mode="valid").round(2)
    boundaries = np.r_[0, np.flatnonzero(np.diff(smooth) != 0) + 1, len(samples) - 1]
    nodes = {"start": samples[0, 1:].tolist()}
    edges = {}
    start = "start"
    for i, (a, b) in enumerate(itertools.pairwise(boundaries)):
        finish = "start" if b == len(samples) - 1 else f"join{i}"
        if finish != "start":
            nodes[finish] = samples[b, 1:].tolist()
        segment = samples[a : b + 1].copy()
        segment[:, 0] -= samples[a, 0]
        edges[f"segment{i}"] = {
            "from": start,
            "to": finish,
            "widthM": float(smooth[a]),
            "surface": "asphalt",
            "bidirectional": True,
            "samples": segment.round(3).tolist(),
        }
        start = finish
    return {"nodes": nodes, "edges": edges}


def build_loop(db, output):
    track, origin = project_route(db.route(ROUTE)["points"])
    windows = corridor(track, origin)
    print(
        f"Route {track.length:.1f} m, {len(windows)} windows, {sum(len(c) for _, c in windows)} tiles"
    )
    if not db.offline:
        fetch(db, windows)
    extent = envelope(box for box, _ in windows)
    lake = shp.union_all(
        [
            polygon(f, origin)
            for f in db.features(WATER, extent, "NAME", maximum=1000)
            if f["attributes"]["NAME"] in LAKES
        ]
    ).simplify(0.5)
    shp.prepare(lake)
    samples, level = course(db, track, origin, windows, lake)
    named, query, bridges = osm_features(db, origin, extent)
    spans = bridge_spans(samples, bridges)
    print(f"Matched {len(spans)} bridge decks")
    # Tower footprints alongside bascule bridges are not residential buildings.
    # Exclude very narrow towers from the procedural housing layer at the decks.
    deck_ends = shp.STRtree(bridges)
    labels = road_names(samples, named)
    print(f"Matched {len(labels)} named streets and trails")
    shoulder = shp.LineString(samples[:, [1, 3]]).simplify(0.15).buffer(WIDTH / 2 + 2)
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    refs = []
    totals = Counter()
    for i, (box, cells) in enumerate(windows, 1):
        bounds = local(box, origin)
        if i % 10 == 0:
            print(f"Generating block {i}/{len(windows)}")
        window = dem_window(box)
        dem = db.dem(window)
        tiles = {(x, z): terrain(x, z, dem, local(window, origin), lake, level) for x, z in cells}
        footprints, streets = query(bounds)
        footprints = [
            (poly, h)
            for poly, h in footprints
            if not (
                h
                and h > 10
                and poly.area < 25
                and deck_ends.query(poly, predicate="dwithin", distance=14).size
            )
        ]
        clear = shoulder.intersection(shp.box(*bounds).buffer(24))
        add_features(tiles, origin, clear, lake, footprints, streets, db.trees(box))
        for (x, z), data in tiles.items():
            path = f"terrain/{len(refs)}.json"
            write_json(output / path, data)
            refs.append(
                {"path": path, "positionM": [x + SIZE // 2, 0, z + SIZE // 2], "radiusM": 300}
            )
            totals.update(
                {key: len(data[key]) for key in ["water", "trees", "buildings", "streets"]}
            )
    network = road_network(samples, named)
    write_json(output / "roads.json", network)
    lon, lat = Transformer.from_crs(CRS, 4326, always_xy=True).transform(*origin)
    credits = geographic_credits(f"https://ridewithgps.com/routes/{ROUTE}")
    credits.append(CREDIT)
    save_manifest(
        output,
        "Lake Washington Loop",
        lon,
        lat,
        refs,
        level,
        labels,
        credits,
        COPYRIGHT,
        spans,
        network["edges"],
    )
    print(output, dict(totals))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".local/cache/geo"))
    parser.add_argument("--output", type=Path, default=Path(".local/worlds/lake-washington-loop"))
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    build_loop(Sources(args.cache, args.offline), args.output)

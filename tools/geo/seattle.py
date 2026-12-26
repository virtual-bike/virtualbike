"""High-resolution Seattle provider. Geography-specific assumptions belong here."""

import math
import re
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import shapely as shp
from geometry import (
    SIZE,
    STEP,
    WIDTH,
    add_features,
    bridge_spans,
    close_lap,
    parts,
    ring,
    road_names,
    road_network,
    save_manifest,
)
from pyproj import Transformer
from scipy.ndimage import (
    gaussian_filter1d,
    map_coordinates,
    maximum_filter1d,
    median_filter,
)
from shapely.ops import substring
from sources import BUILDINGS, CRS, STREETS, TREE, WATER, write_json

ROUTE = 42329875
LAKES = {"Lake Washington", "Lake Union", "Mercer Slough", "Sammamish River"}


def project(points, start, length):
    if not (0 <= start and 20 <= length <= 8000):
        raise ValueError("Expected a non-negative offset and a 20–8000 m segment.")
    if not 2 <= len(points) <= 150000:
        raise ValueError("Expected 2–150,000 GPS points.")
    ll = np.array([p[:2] for p in points], dtype=float)
    if not np.isfinite(ll).all() or (np.abs(ll) > [180, 90]).any():
        raise ValueError("Expected WGS84 longitude and latitude.")
    x, y = Transformer.from_crs(4326, CRS, always_xy=True).transform(*ll.T, errcheck=True)
    route = shp.LineString(np.column_stack((x, y)))
    if start + length > route.length + 0.01:
        raise ValueError(f"Segment extends past route length ({route.length / 1000:.3f} km).")
    section = substring(route, start, start + length)
    if np.max(np.linalg.norm(np.diff(section.coords, axis=0), axis=1)) > 500:
        raise ValueError("Track has gaps over 500 m. Choose a continuous GPX.")
    origin = np.floor(section.coords[0]).astype(int)
    # A single UTM frame keeps the DEM, line and features registered.
    local = shp.transform(section, lambda xy: (xy - origin) * [1, -1])
    west, north, east, south = local.bounds
    # Leave roughly two tiles of distant scenery around the track.
    margin = 2 * SIZE - 2 * STEP
    x0, z0 = math.floor((west - margin) / SIZE) * SIZE, math.floor((north - margin) / SIZE) * SIZE
    x1, z1 = math.ceil((east + margin) / SIZE) * SIZE, math.ceil((south + margin) / SIZE) * SIZE
    if (x1 - x0) * (z1 - z0) > 32_000_000:
        raise ValueError("Select a smaller area (maximum 32 km² including margins).")
    return local, origin, (x0, z0, x1, z1)


def heights(dem, bounds, x, z):
    # Samples sit at the centers of the 1 m source pixels.
    return map_coordinates(
        dem, [z - bounds[1] - 0.5, x - bounds[0] - 0.5], order=1, mode="nearest"
    ).astype(float)


def road(section, dem, bounds):
    d = np.linspace(0, section.length, math.ceil(section.length / 2) + 1)
    raw = shp.get_coordinates(shp.line_interpolate_point(section, d))
    line = gaussian_filter1d(raw, 2.5, mode="nearest", axis=0)
    x, z = line.T
    altitude = heights(dem, bounds, x, z)
    y = gaussian_filter1d(median_filter(altitude, 5, mode="nearest"), 6, mode="nearest")
    s = np.r_[0, np.cumsum(np.hypot(np.diff(x), np.diff(z)))]
    if np.any(np.diff(s) < 0.01) or np.any(abs(np.diff(y)) > 0.4 * np.diff(s)):
        raise ValueError("Check track geometry, bridges or other DEM artifacts before riding.")
    samples = np.column_stack((s, x, y, z)).round(3).tolist()
    edge = {
        "from": "start",
        "to": "finish",
        "samples": samples,
        "widthM": WIDTH,
        "surface": "asphalt",
        "bidirectional": True,
    }
    return {"edges": {"road": edge}, "nodes": {"start": samples[0][1:], "finish": samples[-1][1:]}}


def polygon(feature, origin):
    rings = [((np.asarray(ring) - origin) * [1, -1]) for ring in feature["geometry"]["rings"]]
    return shp.build_area(shp.MultiLineString(rings))


def water_surface(dem, bounds, lake):
    # The hydro-flattened DEM contains a strong mode at the lake elevation.
    x, z = np.meshgrid(np.arange(bounds[0], bounds[2], 8), np.arange(bounds[1], bounds[3], 8))
    mask = shp.contains_xy(lake, x, z)
    if not np.any(mask):
        return float(dem.min()) - 10
    values, counts = np.unique(
        np.round(heights(dem, bounds, x[mask], z[mask]), 2), return_counts=True
    )
    return float(values[counts.argmax()])


def terrain(x, z, dem, bounds, lake, level):
    box = shp.box(x, z, x + SIZE, z + SIZE)
    extent = np.arange(0, SIZE + 1, STEP)
    X, Z = np.meshgrid(x + extent, z + extent)
    h = heights(dem, bounds, X, Z)
    h[shp.intersects_xy(lake, X, Z)] = level - 0.85
    water = [ring(p) for p in parts(lake.intersection(box), shp.Polygon) if p.area >= 0.1]
    return {
        "x": x,
        "z": z,
        "rows": len(extent),
        "cols": len(extent),
        "step": STEP,
        "heights": h.round(2).ravel().tolist(),
        "water": water,
        "trees": [],
        "streets": [],
        "buildings": [],
    }


def populate(tiles, db, bounds, origin, samples, lake):
    footprints = (
        (shape, None)
        for f in db.features(BUILDINGS, bounds, "OBJECTID")
        for shape in parts(polygon(f, origin), shp.Polygon)
    )
    named = [
        (f["attributes"]["ONSTREET"], shp.LineString((np.array(path) - origin) * [1, -1]))
        for f in db.features(STREETS, bounds, "ONSTREET", "STATUS='INSVC'")
        for path in f["geometry"]["paths"]
    ]
    shoulder = shp.LineString(samples[:, [1, 3]]).buffer(WIDTH / 2 + 2)
    add_features(
        tiles,
        shoulder,
        lake,
        footprints,
        [line for _, line in named],
        canopy_points(db.trees(bounds), origin),
    )
    return road_names(samples, named)


def canopy_points(canopy, origin):
    for f in canopy:
        attr, p = f["attributes"], f["geometry"]
        h = round(attr["Height"] * 0.3048, 1)
        if h < 2.5 or h > 90:
            continue
        x, z = round(float(p["x"] - origin[0]), 2), round(float(origin[1] - p["y"]), 2)
        intensity = attr["Intensity"]
        tree = [x, z, h]
        if intensity is not None and intensity < 200:
            tree.append("deciduous" if intensity < 120 else "conifer")
        yield tree


def build(db, points, start, length, output, name, route_source):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", output.name):
        raise ValueError("Use a short output folder name with letters, digits, '-' or '_'.")
    track, origin, bounds = project(points, start, length)
    x0, z0, x1, z1 = bounds
    e, n = map(int, origin)
    box = e + x0, n - z1, e + x1, n - z0
    lon, lat = Transformer.from_crs(CRS, 4326, always_xy=True).transform(e, n)
    if not (-122.48 < lon < -122.21 and 47.46 < lat < 47.75):
        raise ValueError("This data provider covers Seattle, Washington. Select a local route.")
    dem = db.dem(box)
    roads = road(track, dem, bounds)
    samples = np.asarray(roads["edges"]["road"]["samples"])
    waters = [
        polygon(f, origin)
        for f in db.features(WATER, box, "NAME", maximum=1000)
        if f["attributes"]["NAME"] == "Lake Washington"
    ]
    lake = shp.union_all(waters).intersection(shp.box(*bounds)).simplify(0.5)
    shp.prepare(lake)
    level = water_surface(dem, bounds, lake)
    tiles = {
        (x, z): terrain(x, z, dem, bounds, lake, level)
        for z in range(z0, z1, SIZE)
        for x in range(x0, x1, SIZE)
    }
    labels = populate(tiles, db, box, origin, samples, lake)
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    refs = []
    for k, ((x, z), data) in enumerate(tiles.items()):
        path = f"terrain/{k}.json"
        write_json(output / path, data)
        refs.append({"path": path, "positionM": [x + SIZE // 2, 0, z + SIZE // 2], "radiusM": 300})
    write_json(output / "roads.json", roads)
    credits = geographic_credits(route_source)
    credits.append(
        {
            "author": "City of Seattle · Building Outlines 2023 and Seattle Streets",
            "files": ["world.json", "terrain/*"],
            "license": "No accuracy warranty. Review dataset terms before redistribution.",
            "source": "https://data.seattle.gov/",
            "datasets": [
                "https://www.arcgis.com/home/item.html?id=1ea2f226716e417e8a554476f4337c51",
                "https://www.arcgis.com/home/item.html?id=f91318f1cc43489fb0e7aca2fde22899",
            ],
        }
    )
    save_manifest(
        output,
        name,
        lon,
        lat,
        refs,
        level,
        labels,
        credits,
        "USGS 3DEP · King County · City of Seattle",
        datum="NAVD88",
    )
    dy = np.diff(samples[:, 2])
    grades = dy * 100 / np.diff(samples[:, 0])
    print(
        f"{output}: {samples[-1, 0]:.1f} m, {dy[dy > 0].sum():.1f} m gain, "
        f"grades {grades.min():.1f} to {grades.max():.1f}%, lake {level:.2f} m, {len(tiles)} tiles"
    )
    for field in ["trees", "streets", "buildings", "water"]:
        print(
            field,
            sum(len(t[field]) for t in tiles.values()),
            "max/tile",
            max(len(t[field]) for t in tiles.values()),
        )


def geographic_credits(route_source):
    return [
        {
            "author": "Route author",
            "files": ["world.json", "roads.json"],
            "license": "Local build. Obtain permission before redistribution.",
            "source": route_source,
        },
        {
            "author": "USGS 3DEP · WA_KingCounty_2021_B21",
            "files": ["roads.json", "terrain/*"],
            "license": "Public domain",
            "source": "https://www.fisheries.noaa.gov/inport/item/78465",
        },
        {
            "author": "King County · Tree Canopy 2021 and Open Water",
            "files": ["terrain/*"],
            "license": "No sale without agreement. Check third-party rights.",
            "source": "https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights",
            "datasets": [
                "https://www.arcgis.com/home/item.html?id=0c93efe355fb4c418d8153ce3f781998",
                "https://www.arcgis.com/home/item.html?id=2a4c8808713946d8ac22e9b7b27b284f",
            ],
        },
    ]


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
    from osm import cached_extract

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


def build_loop(db, output, name=None):
    from osm import COPYRIGHT, CREDIT, osm_features

    name = name or "Lake Washington Loop"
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
        add_features(tiles, clear, lake, footprints, streets, canopy_points(db.trees(box), origin))
        for (x, z), data in tiles.items():
            path = f"terrain/{len(refs)}.json"
            write_json(output / path, data)
            refs.append(
                {"path": path, "positionM": [x + SIZE // 2, 0, z + SIZE // 2], "radiusM": 300}
            )
            totals.update(
                {key: len(data[key]) for key in ["water", "trees", "buildings", "streets"]}
            )
    network = road_network(samples, [line for name, line in named if name in TRAILS], loop=True)
    write_json(output / "roads.json", network)
    lon, lat = Transformer.from_crs(CRS, 4326, always_xy=True).transform(*origin)
    credits = geographic_credits(f"https://ridewithgps.com/routes/{ROUTE}")
    credits.append(CREDIT)
    save_manifest(
        output,
        name,
        lon,
        lat,
        refs,
        level,
        labels,
        credits,
        "USGS 3DEP · King County · " + COPYRIGHT,
        spans,
        network["edges"],
        datum="NAVD88",
    )
    print(output, dict(totals))


def reference(output):
    from pathlib import Path

    return (
        ROUTE,
        output or Path(".local/worlds/lake-washington-loop"),
    )


def select_survey(args, loop):
    if args.provider == "seattle":
        if args.elevation == "track":
            raise ValueError(
                "Seattle surveys use the ground DEM. Choose --provider global for track elevations."
            )
        if loop and args.rwgps != ROUTE:
            raise ValueError(
                "The survey lap uses the Lake Washington reference. Choose --provider global for other laps."
            )
        if not loop and args.length_km is None:
            raise ValueError("Specify --length-km for a Seattle survey segment.")
        return True
    if args.provider != "auto" or args.rwgps != ROUTE or args.elevation == "track":
        return False
    return loop or (args.start_km == 9.78 and args.length_km == 3.7)

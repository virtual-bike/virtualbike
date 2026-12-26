"""Build a local geographic VirtualBike world from a Seattle track."""

import argparse
import math
import re
import xml.etree.ElementTree as ET
from itertools import groupby
from pathlib import Path

import numpy as np
import rasterio
import requests
import shapely as shp
from pyproj import Transformer
from pyproj.exceptions import ProjError
from scipy.ndimage import gaussian_filter1d, map_coordinates, median_filter
from shapely.ops import substring
from sources import BUILDINGS, CRS, STREETS, WATER, Sources, write_json

SIZE = 320
STEP = 4
WIDTH = 7.6


def gpx(path):
    if path.stat().st_size > 24 * 1024 * 1024:
        raise ValueError("Select a GPX smaller than 24 MiB.")
    root = ET.parse(path).getroot()
    tracks = root.findall(".//{*}trkseg") or root.findall(".//{*}rte")
    if len(tracks) != 1:
        raise ValueError("Select one continuous GPX segment or route.")
    return [
        (float(pt.get("lon", "nan")), float(pt.get("lat", "nan")))
        for pt in tracks[0]
        if pt.tag.split("}")[-1] in ("trkpt", "rtept")
    ]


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


def parts(geometry, kind):
    if geometry.is_empty:
        return
    if isinstance(geometry, kind):
        yield geometry
    elif hasattr(geometry, "geoms"):
        for child in geometry.geoms:
            yield from parts(child, kind)


def ring(shape):
    return np.asarray(shape.exterior.coords[:-1]).round(2).tolist()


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


def road_names(samples, streets):
    """Find sustained street matches and drop brief jumps to crossing streets."""
    if not streets:
        return []
    points = shp.points(samples[:, [1, 3]])
    index = shp.STRtree([line for _, line in streets])
    matches = index.nearest(points)
    distances = shp.distance(index.geometries.take(matches), points)
    names = [streets[i][0] if d <= 10 else None for i, d in zip(matches, distances)]
    s = np.r_[0, np.cumsum(np.hypot(np.diff(samples[:, 0]), np.diff(samples[:, 2])))]
    changes = []
    for name, indices in groupby(range(len(names)), names.__getitem__):
        run = list(indices)
        if not name or s[run[-1]] - s[run[0]] < 36:
            continue
        pretty = " ".join(
            w.title() if w not in {"NE", "NW", "SE", "SW"} else w for w in name.split()
        )
        if not name.isupper():
            pretty = name
        if not changes or changes[-1]["name"] != pretty:
            changes.append({"startM": round(float(s[run[0]]), 1), "name": pretty})
    return changes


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
        tiles, origin, shoulder, lake, footprints, [line for _, line in named], db.trees(bounds)
    )
    return road_names(samples, named)


def add_features(tiles, origin, shoulder, lake, footprints, roads, canopy):
    """Assign whole buildings and trees by center, clip streets at tile edges."""

    def tile(x, z):
        return tiles.get((math.floor(x / SIZE) * SIZE, math.floor(z / SIZE) * SIZE))

    shp.prepare(shoulder)
    buildings = []
    for shape, height in footprints:
        if shape.area < 14 or shoulder.intersects(shape):
            continue
        c = shape.centroid
        entry = tile(c.x, c.y)
        if entry:
            h = height or (3.6 if shape.area < 85 else 6.3 if shape.area < 360 else 9.4)
            entry["buildings"].append({"ring": ring(shape.simplify(0.5)), "height": h})
            buildings.append(shape)

    streets = []
    for street in roads:
        street = street.simplify(0.5)
        if shoulder.intersects(street):
            street = street.difference(shoulder)
        streets.extend(parts(street, shp.LineString))
    index = shp.STRtree(streets)
    for (x, z), entry in tiles.items():
        square = shp.box(x, z, x + SIZE, z + SIZE)
        for i in index.query(square):
            for line in parts(streets[i].intersection(square), shp.LineString):
                if line.length > 1:
                    entry["streets"].append(np.asarray(line.coords).round(2).tolist())

    trees = []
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
        trees.append(tree)
    if not trees:
        return
    points = shp.points([t[:2] for t in trees])
    exclude = shp.intersects(shoulder, points) | shp.intersects(lake, points)
    for features, margin in [(buildings, 0.5), (streets, 2.8)]:
        hits = shp.STRtree(features).query(points, predicate="dwithin", distance=margin)
        exclude[hits[0]] = True
    for tree, hidden in zip(trees, exclude):
        entry = tile(*tree[:2])
        if entry and not hidden:
            entry["trees"].append(tree)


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
    save_manifest(output, name, lon, lat, refs, level, labels, credits, "City of Seattle")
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


def save_manifest(
    output, name, lon, lat, refs, level, labels, credits, source, bridges=None, edges=("road",)
):
    manifest = {
        "formatVersion": "0.1",
        "id": output.name,
        "name": name,
        "roads": "roads.json",
        "origin": {
            "longitudeDeg": lon,
            "latitudeDeg": lat,
            "heightM": 0,
            "verticalDatum": "NAVD88",
        },
        "routes": [
            {
                "id": "outbound",
                "name": name,
                "steps": [{"edge": key, "reverse": False} for key in edges],
            }
        ],
        "tiles": [],
        "credits": credits,
        "environment": {
            "kind": "geographic",
            "waterLevelM": level,
            "tiles": refs,
            "roadNames": labels,
            "attribution": "USGS 3DEP · King County · " + source,
        },
    }
    if bridges:
        manifest["environment"]["bridges"] = bridges
    write_json(output / "world.json", manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--rwgps", type=int)
    source.add_argument("--gpx", type=Path)
    parser.add_argument("--start-km", type=float, default=0)
    parser.add_argument("--length-km", type=float, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--cache", type=Path, default=Path(".local/cache/geo"))
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    try:
        db = Sources(args.cache, args.offline)
        if args.gpx:
            points, source = gpx(args.gpx), "Local GPX"
        else:
            points = db.route(args.rwgps)["points"]
            source = f"https://ridewithgps.com/routes/{args.rwgps}"
        build(
            db, points, args.start_km * 1000, args.length_km * 1000, args.output, args.name, source
        )
    except (
        ValueError,
        OSError,
        ET.ParseError,
        ProjError,
        rasterio.errors.RasterioError,
        requests.RequestException,
    ) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()

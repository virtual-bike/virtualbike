"""Read roads, cycleways and building outlines from the regional OpenStreetMap extract."""

import re

import osmium
import shapely as shp
from pyproj import Transformer
from sources import CRS

EXTRACT = "https://download.bbbike.org/osm/bbbike/Seattle/Seattle.osm.pbf"
COPYRIGHT = "© OpenStreetMap contributors"
CREDIT = {
    "author": COPYRIGHT,
    "files": ["world.json", "terrain/*"],
    "license": "Open Database License (ODbL) 1.0",
    "source": "https://www.openstreetmap.org/copyright",
    "datasets": [EXTRACT],
}

STREETS = {
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "residential",
    "unclassified",
    "living_street",
    "pedestrian",
    "motorway_link",
    "trunk_link",
    "primary_link",
    "secondary_link",
    "tertiary_link",
}


def cached_extract(db):
    path = db.cache / "Seattle.osm.pbf"
    if not path.exists():
        if db.offline:
            raise ValueError("Seattle OSM extract missing. Run once without --offline.")
        tmp = path.with_suffix(".part")
        with db.http.get(EXTRACT, stream=True, timeout=90) as response:
            response.raise_for_status()
            with tmp.open("wb") as f:
                for chunk in response.iter_content(1024 * 1024):
                    f.write(chunk)
        tmp.replace(path)
    return path


def height(tags):
    value = tags.get("height", "")
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(m|ft)?", value)
    if match:
        h = float(match[1]) * (0.3048 if match[2] == "ft" else 1)
        if 2.5 <= h <= 350:
            return round(h, 2)
    levels = tags.get("building:levels", "")
    if re.fullmatch(r"\d{1,2}", levels) and int(levels) > 0:
        return round(int(levels) * 3.15, 2)
    return None


def osm_features(db, origin, extent):
    """Index local OSM ways once. Distant features are filtered before reprojection."""
    stream = (
        osmium.FileProcessor(cached_extract(db))
        .with_locations()
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.KeyFilter("building", "highway"))
    )
    to_ll = Transformer.from_crs(CRS, 4326, always_xy=True)
    a, b, c, d = to_ll.transform_bounds(*extent)
    bbox = stream.header.box()
    if not (
        a >= bbox.bottom_left.lon
        and b >= bbox.bottom_left.lat
        and c <= bbox.top_right.lon
        and d <= bbox.top_right.lat
    ):
        raise ValueError("Route lies outside the Seattle OSM extract.")
    factory = osmium.geom.WKBFactory()
    lines = []
    tags = []
    deck = []
    for way in stream:
        pt = way.nodes[0]
        if not pt.location.valid() or not (
            a - 0.01 < pt.lon < c + 0.01 and b - 0.01 < pt.lat < d + 0.01
        ):
            continue
        if way.tags.get("building") and way.is_closed() and len(way.nodes) >= 4:
            tag = ("building", height(way.tags))
        elif (road := way.tags.get("highway")) in STREETS or road in {
            "cycleway",
            "footway",
            "path",
        }:
            name = way.tags.get("name")
            if road not in STREETS and not name and not way.tags.get("bridge"):
                continue
            tag = (road, name)
        else:
            continue
        try:
            lines.append(factory.create_linestring(way))
        except (osmium.InvalidLocationError, RuntimeError):
            # Ways that leave the extract may have missing nodes.
            continue
        if tag[0] != "building" and way.tags.get("bridge") not in (None, "no"):
            deck.append(len(tags))
        tags.append(tag)
    if not lines:
        raise ValueError("OSM features missing.")
    project = Transformer.from_crs(4326, CRS, always_xy=True)

    def coordinates(lon, lat):
        x, y = project.transform(lon, lat)
        return x - origin[0], origin[1] - y

    geometry = shp.transform(shp.from_wkb(lines), coordinates, interleaved=False)
    named = [
        (name, line) for (kind, name), line in zip(tags, geometry) if kind != "building" and name
    ]
    index = shp.STRtree(geometry)

    def query(bounds):
        buildings = []
        streets = []
        for i in index.query(shp.box(*bounds)):
            line = geometry[i]
            kind, value = tags[i]
            if kind == "building":
                shape = shp.Polygon(line)
                if shape.is_valid:
                    buildings.append((shape, value))
            elif kind in STREETS:
                streets.append(line)
        return buildings, streets

    return named, query, geometry[deck]

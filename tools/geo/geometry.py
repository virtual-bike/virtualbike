"""Shared VirtualBike road, terrain and manifest conventions."""

import itertools
import math
from itertools import groupby

import numpy as np
import shapely as shp
from sources import write_json

SIZE = 320
STEP = 4
WIDTH = 7.6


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
        pretty = pretty[:150]
        if not changes or changes[-1]["name"] != pretty:
            changes.append({"startM": round(float(s[run[0]]), 1), "name": pretty})
    return changes


def add_features(tiles, shoulder, lake, footprints, roads, canopy):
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
            footprint = ring(shape.simplify(0.5))
            if not 3 <= len(footprint) <= 1024:
                continue
            entry["buildings"].append({"ring": footprint, "height": h})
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

    trees = list(canopy)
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
    if not len(bridges):
        return []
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


def road_network(samples, paths, *, loop):
    """Split only sustained trail matches. Never move or resample a road vertex."""
    points = shp.points(samples[:, [1, 3]])
    hits, _ = shp.STRtree(paths).query_nearest(points, max_distance=7.5, all_matches=False)
    widths = np.full(len(samples) - 1, WIDTH)
    for run in np.split(hits, np.flatnonzero(np.diff(hits) > 45) + 1):
        # Ignore isolated street crossings. Bridge brief gaps between named trail sections.
        if len(run) < 60:
            continue
        widths[run[0] : run[-1]] = 3.4
    # Four two-meter samples on each side soften the visual transition.
    smooth = np.convolve(np.pad(widths, (4, 4), mode="edge"), np.ones(9) / 9, mode="valid").round(
        2
    )
    boundaries = np.r_[0, np.flatnonzero(np.diff(smooth) != 0) + 1, len(samples) - 1]
    nodes = {"start": samples[0, 1:].tolist()}
    edges = {}
    start = "start"
    for i, (a, b) in enumerate(itertools.pairwise(boundaries)):
        finish = ("start" if loop else "finish") if b == len(samples) - 1 else f"join{i}"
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


def save_manifest(
    output,
    name,
    lon,
    lat,
    refs,
    level,
    labels,
    credits,
    attribution,
    bridges=None,
    edges=("road",),
    *,
    datum,
    mapped_water=False,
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
            "verticalDatum": datum,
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
            "attribution": attribution,
        },
    }
    if mapped_water:
        manifest["environment"]["mappedWater"] = True
    if bridges:
        manifest["environment"]["bridges"] = bridges
    write_json(output / "world.json", manifest)

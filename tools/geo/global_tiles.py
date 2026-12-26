"""Route-local projection and cached global elevation and vector tiles."""

import math
import re
import warnings
from functools import lru_cache

import numpy as np
import rasterio
import shapely as shp
from geometry import parts
from pyproj import Transformer
from shapely.geometry import shape

DEM_ZOOM = 13
VECTOR_ZOOM = 14
TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
PLANET = "https://tiles.openfreemap.org/planet"
COVER = {
    "residential": 1,
    "industrial": 1,
    "commercial": 1,
    "grass": 2,
    "park": 2,
    "farmland": 3,
    "wood": 4,
    "forest": 4,
    "sand": 5,
    "bare_rock": 6,
    "ice": 7,
}


class Frame:
    """Local east/south metres. Keep XYZ columns continuous across the antimeridian."""

    def __init__(self, lon, lat):
        self.lon, self.lat = lon, lat
        self.transform = Transformer.from_crs(
            4326, f"+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m", always_xy=True
        )

    def project(self, lon, lat):
        x, y = self.transform.transform(lon, lat, errcheck=True)
        return x, -y

    def geographic(self, x, z):
        return self.transform.transform(x, -z, direction="INVERSE", errcheck=True)

    def xyz(self, x, z, zoom):
        lon, lat = self.geographic(x, z)
        if np.any(np.abs(lat) > 85.05112878):
            raise ValueError("Outside Web Mercator tile coverage. Use --provider track.")
        n = 2**zoom
        lon = self.lon + ((lon - self.lon + 180) % 360 - 180)
        return (lon + 180) * n / 360, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) * n / 2

    def local(self, u, v, zoom):
        n = 2**zoom
        return self.project(
            u * 360 / n - 180, np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * v / n))))
        )


class Tiles:
    def __init__(self, db, frame):
        self.db, self.frame = db, frame
        self.dem = lru_cache(20)(self._dem)
        self.vector = lru_cache(8)(self._vector)
        self.template = None

    def read(self, url, key):
        path = self.db.cache / "global" / key
        if path.is_file():
            return path.read_bytes()
        if self.db.offline:
            raise ValueError(
                f"Missing cached tile {key}. Build once online or use --provider track."
            )
        response = self.db.http.get(url, timeout=35)
        response.raise_for_status()
        data = response.content
        if len(data) > 16 * 1024**2:
            raise ValueError(f"Oversized map tile {key}")
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_suffix(".part")
        temp.write_bytes(data)
        temp.replace(path)
        return data

    def _dem(self, i, j):
        key = f"{DEM_ZOOM}/{i % (2**DEM_ZOOM)}/{j}.png"
        data = self.read(f"{TERRARIUM}/{key}", f"terrarium/{key}")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", rasterio.errors.NotGeoreferencedWarning)
            with rasterio.MemoryFile(data) as mem, mem.open() as src:
                if (src.width, src.height) != (256, 256) or src.count < 3:
                    raise ValueError("Invalid Terrarium elevation tile")
                red, green, blue = src.read((1, 2, 3), out_dtype="float32")
        return red * 256 + green + blue / 256 - 32768

    def heights(self, x, z):
        """Bilinear DEM sampling at pixel centers, including shared borders."""
        u, v = self.frame.xyz(x, z, DEM_ZOOM)
        px, py = u * 256 - 0.5, v * 256 - 0.5
        a, b = np.floor(px).astype(int), np.floor(py).astype(int)
        result = np.zeros_like(px)
        for dx, wx in ((0, 1 - (px - a)), (1, px - a)):
            for dy, wy in ((0, 1 - (py - b)), (1, py - b)):
                col, row = a + dx, b + dy
                keys = (col // 256) * 2**DEM_ZOOM + row // 256
                for k in np.unique(keys):
                    i, j = divmod(int(k), 2**DEM_ZOOM)
                    mask = keys == k
                    result[mask] += (
                        self.dem(i, j)[row[mask] % 256, col[mask] % 256] * wx[mask] * wy[mask]
                    )
        return result

    def _vector(self, i, j):
        import mapbox_vector_tile

        if self.template is None:
            templates = self.db.request(PLANET).get("tiles", [])
            if not templates or not re.fullmatch(
                re.escape(PLANET) + r"/[A-Za-z0-9_-]+/\{z\}/\{x\}/\{y\}\.pbf", templates[0]
            ):
                raise ValueError("Unexpected OpenFreeMap tile template")
            self.template = templates[0]
        url = self.template.format(z=VECTOR_ZOOM, x=i % 2**VECTOR_ZOOM, y=j)
        raw = self.read(url, "openfreemap/" + url.removeprefix(PLANET + "/"))
        layers = (
            mapbox_vector_tile.decode(raw, default_options={"y_coord_down": True}) if raw else {}
        )
        projected, tags = [], []
        # Keep polygons intact at building boundaries, but clip the duplicated
        # edge buffer of street and land layers to its source tile.
        for layer in (
            "landcover",
            "landuse",
            "water",
            "building",
            "transportation",
            "transportation_name",
        ):
            if layer not in layers:
                continue
            shapes = []
            extent = layers[layer]["extent"]
            tile = shp.box(0, 0, extent, extent)
            for f in layers[layer]["features"]:
                attr = f["properties"]
                kind = attr.get("class") if layer in ("landcover", "landuse") else layer
                if kind not in COVER and kind not in (
                    "water",
                    "building",
                    "transportation",
                    "transportation_name",
                ):
                    continue
                geom = shape(f["geometry"])
                if geom.is_empty:
                    continue
                if not geom.is_valid:
                    geom = shp.make_valid(geom)
                if kind == "building":
                    pt = geom.centroid
                    if not (0 <= pt.x < extent and 0 <= pt.y < extent):
                        continue
                elif not tile.covers(geom):
                    geom = geom.intersection(tile)
                if geom.is_empty:
                    continue
                shapes.append(geom)
                tags.append((kind, attr))
            if shapes:
                # MVT layers can have different coordinate extents.
                projected.extend(
                    shp.transform(
                        np.asarray(shapes, dtype=object),
                        lambda x, y, scale=extent: self.frame.local(
                            i + x / scale, j + y / scale, VECTOR_ZOOM
                        ),
                        interleaved=False,
                    )
                )
        return shp.STRtree(projected), tags

    def features(self, box):
        x0, z0, x1, z1 = box
        u, v = self.frame.xyz(np.array([x0, x1, x1, x0]), np.array([z0, z0, z1, z1]), VECTOR_ZOOM)
        rect = shp.box(*box)
        for i in range(math.floor(u.min()), math.floor(u.max()) + 1):
            for j in range(math.floor(v.min()), math.floor(v.max()) + 1):
                index, tags = self.vector(i, j)
                for k in index.query(rect, predicate="intersects"):
                    kind, attr = tags[k]
                    geom = index.geometries[k]
                    if kind.startswith("transportation"):
                        if attr.get("brunnel") == "tunnel":
                            continue
                        for line in parts(geom, shp.LineString):
                            yield kind, attr, line
                    else:
                        for poly in parts(geom, shp.Polygon):
                            if poly.is_valid:
                                yield kind, attr, poly

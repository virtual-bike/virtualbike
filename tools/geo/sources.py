"""Read georeferenced elevation and vector layers for a Seattle route corridor."""

import hashlib
import json
import math
import os
from pathlib import Path

import numpy as np
import rasterio
import requests
from rasterio.windows import from_bounds
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

# UTM coordinates keep all inter-layer measurements in meters. The 2021 DEM uses
# NAD83 / UTM 10N with NAVD88 elevations and 6 m overlap between adjacent COGs.
CRS = 26910
USGS = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/WA_KingCounty_2021_B21/TIFF/"
SEATTLE = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/"
KING = "https://services.arcgis.com/Ej0PsM5Aw677QF1W/arcgis/rest/services/"
TREE = KING + "Tree_Canopy_2021_Tree_Points__forrealthistime/FeatureServer"
WATER = KING + "WTRBDY_AREA_485/FeatureServer/0"
BUILDINGS = SEATTLE + "Building_Outlines_2023/FeatureServer/0"
STREETS = SEATTLE + "Seattle_Streets_1/FeatureServer/0"


def write_json(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix(".part")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, allow_nan=False, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


class Sources:
    def __init__(self, cache, offline):
        self.cache = Path(cache)
        self.cache.mkdir(mode=0o700, exist_ok=True, parents=True)
        self.offline = offline
        self.http = requests.Session()
        self.http.mount(
            "https://",
            HTTPAdapter(
                max_retries=Retry(
                    total=3, backoff_factor=0.6, status_forcelist=[429, 500, 502, 503, 504]
                )
            ),
        )

    def request(self, url, **params):
        key = hashlib.sha256(json.dumps([url, params], sort_keys=True).encode()).hexdigest()
        path = self.cache / (key + ".json")
        if path.is_file():
            return json.loads(path.read_bytes())
        if self.offline:
            raise ValueError(f"Cache missing for {url}. Run once without --offline.")
        response = self.http.get(url, params=params, timeout=45)
        response.raise_for_status()
        data = response.json()
        if "error" in data:
            raise ValueError(f"{url}: {data['error']}")
        write_json(path, data)
        return data

    def route(self, route_id):
        # Reuse the app's credentials without ever copying them into build files.
        path = self.cache / f"rwgps-{int(route_id)}.json"
        if not path.exists():
            if self.offline:
                raise ValueError("Route missing in cache. Run once without --offline.")
            local = "http://127.0.0.1:5173/api/route"
            try:
                r = self.http.get(
                    local,
                    params={"id": route_id},
                    headers={"X-VirtualBike": "1"},
                    timeout=30,
                    allow_redirects=False,
                )
            except requests.ConnectionError as error:
                raise ValueError(
                    "Start npm run dev on port 5173 for Ride with GPS imports."
                ) from error
            if r.status_code != 200:
                raise ValueError(
                    f"Local Ride with GPS service returned {r.status_code}. Check .env.local."
                )
            route = r.json()
            write_json(path, {"points": route["points"], "name": route["name"]})
        return json.loads(path.read_bytes())

    def features(self, layer, bounds, fields, where="1=1", maximum=2000):
        offset = 0
        while True:
            result = self.request(
                layer + "/query",
                f="json",
                where=where,
                outFields=fields,
                inSR=CRS,
                outSR=CRS,
                geometry=",".join(map(str, bounds)),
                geometryType="esriGeometryEnvelope",
                spatialRel="esriSpatialRelIntersects",
                geometryPrecision=2,
                resultOffset=offset,
                resultRecordCount=maximum,
                orderByFields="OBJECTID ASC",
            )
            features = result["features"]
            yield from features
            if not result.get("exceededTransferLimit"):
                return
            if not features:
                raise ValueError(f"Incomplete feature page from {layer}")
            offset += len(features)

    def trees(self, bounds):
        index = self.request(TREE, f="json")["layers"]
        layers = {l["name"].lower(): l["id"] for l in index}
        for tile in self.features(TREE + "/" + str(layers["tree point index"]), bounds, "TreeTile"):
            name = tile["attributes"]["TreeTile"].lower() + "tree_point"
            yield from self.features(TREE + "/" + str(layers[name]), bounds, "Intensity,Height")

    def dem(self, bounds):
        # Download just the intersecting windows using GDAL HTTP range requests.
        west, south, east, north = bounds
        path = self.cache / ("dem-" + "-".join(map(str, bounds)) + ".npy")
        if path.exists():
            return np.load(path, allow_pickle=False)
        if self.offline:
            raise ValueError("DEM window missing in cache. Run once without --offline.")
        dem = np.full((north - south, east - west), np.nan, dtype=np.float32)
        for x in range(west // 10000, math.ceil(east / 10000)):
            for y in range(south // 10000 + 1, math.ceil(north / 10000) + 1):
                url = USGS + f"USGS_1M_10_x{x}y{y}_WA_KingCounty_2021_B21.tif"
                a, b = max(west, x * 10000), min(east, (x + 1) * 10000)
                c, d = max(south, (y - 1) * 10000), min(north, y * 10000)
                with (
                    rasterio.Env(
                        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                        GDAL_HTTP_MAX_RETRY=3,
                        GDAL_HTTP_TIMEOUT=45,
                    ),
                    rasterio.open(url) as src,
                ):
                    if src.crs.to_epsg() != CRS or src.res != (1, 1):
                        raise ValueError(f"Unexpected grid for {url}")
                    w = from_bounds(a, c, b, d, src.transform)
                    window = rasterio.windows.Window(*[round(n) for n in w.flatten()])
                    dem[north - d : north - c, a - west : b - west] = src.read(
                        1, window=window, masked=True
                    ).filled(np.nan)
        if not np.isfinite(dem).all():
            raise ValueError("Elevation data incomplete. Check the King County DEM coverage.")
        np.save(path, dem)
        return dem

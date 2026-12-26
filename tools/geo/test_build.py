"""Offline tests. All route and geographic inputs here are synthetic."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np
import shapely as shp
from build import gpx
from geometry import SIZE, road_names
from seattle import build, project, road, terrain, water_surface
from sources import Sources


class GeographicWorld(unittest.TestCase):
    def test_gpx_and_segment_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "route.gpx"
            path.write_text(
                '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'
                '<trkpt lon="-122.3" lat="47.5" /><trkpt lon="-122.3" lat="47.499" />'
                "</trkseg></trk></gpx>"
            )
            points = gpx(path)
            section, _, _ = project(points, 10, 80)
            self.assertAlmostEqual(section.length, 80)
            self.assertGreater(section.coords[-1][1], 79)  # South is positive Z.
            with self.assertRaisesRegex(ValueError, "past route"):
                project(points, 80, 80)
            path.write_text("<gpx><trk><trkseg/><trkseg/></trk></gpx>")
            with self.assertRaisesRegex(ValueError, "continuous"):
                gpx(path)

    def test_planar_road(self):
        ramp = np.tile((np.arange(300) + 0.5) * 0.07, (20, 1))
        network = road(shp.LineString([(0, 10), (300, 10)]), ramp, (0, 0, 300, 20))
        samples = network["edges"]["road"]["samples"]
        self.assertEqual(network["nodes"]["start"], samples[0][1:])
        self.assertEqual(network["nodes"]["finish"], samples[-1][1:])
        s, x, y, _ = np.asarray(samples).T
        self.assertEqual(s[0], 0)
        self.assertTrue(np.all(np.diff(s) > 0))
        np.testing.assert_allclose(np.diff(y[30:-30]) / np.diff(x[30:-30]), 0.07, atol=0.001)

    def test_street_matching_rejects_cross_street(self):
        samples = np.array([[i, i, i * 0.1, 0] for i in range(200)])
        streets = [
            ("MAIN ST", shp.LineString([(0, 3), (100, 3)])),
            ("CROSS ST", shp.LineString([(40, -20), (40, 20)])),
            ("RIDGE AVE NE", shp.LineString([(100, 3), (200, 3)])),
        ]
        labels = road_names(samples, streets)
        self.assertEqual([i["name"] for i in labels], ["Main St", "Ridge Ave NE"])
        self.assertAlmostEqual(labels[1]["startM"], 100.5, delta=1.1)

    def test_shared_edges_and_lake(self):
        bounds = (0, 0, 2 * SIZE, SIZE)
        dem = np.full((SIZE, SIZE * 2), 12.0)
        dem[: SIZE // 2, :] = 4.5
        lake = shp.box(0, 0, SIZE * 2, SIZE // 2)
        level = water_surface(dem, bounds, lake)
        self.assertEqual(level, 4.5)
        left, right = [terrain(x, 0, dem, bounds, lake, level) for x in (0, SIZE)]
        n = left["cols"]
        self.assertEqual(left["heights"][n - 1 :: n], right["heights"][::n])
        self.assertEqual(left["heights"][-1], 12)
        self.assertLess(left["heights"][0], level - 0.5)
        self.assertEqual(shp.Polygon(left["water"][0]).area, lake.area / 2)

    def test_cache_misses_do_not_use_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Sources(tmp, True)
            with patch.object(db.http, "get") as request, patch("rasterio.open") as cog:
                with self.assertRaises(ValueError):
                    db.route(123)
                with self.assertRaises(ValueError):
                    db.dem((0, 0, 2, 2))
                with self.assertRaises(ValueError):
                    db.request("https://example.org/arcgis")
                request.assert_not_called()
                cog.assert_not_called()

    def test_arcgis_pagination(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Sources(tmp, True)
            db.request = Mock(
                side_effect=[
                    {"features": [1, 2], "exceededTransferLimit": True},
                    {"features": [3]},
                ]
            )
            result = list(db.features("test", (0, 0, 100, 100), "NAME"))
            self.assertEqual(result, [1, 2, 3])
            self.assertEqual(db.request.call_args.kwargs["resultOffset"], 2)

    def test_build_without_lake(self):
        db = Mock()
        db.dem.side_effect = lambda b: np.full((b[3] - b[1], b[2] - b[0]), 10.0, dtype="float32")
        db.features.return_value = []
        db.trees.return_value = []
        with tempfile.TemporaryDirectory() as tmp, patch("builtins.print"):
            output = Path(tmp) / "example"
            build(db, [(-122.3, 47.5), (-122.3, 47.499)], 0, 90, output, "Example", "GPX")
            world = json.loads((output / "world.json").read_text())
            env = world["environment"]
            self.assertLess(env["waterLevelM"], 10)
            self.assertTrue((output / world["roads"]).is_file())
            self.assertTrue(all((output / t["path"]).is_file() for t in env["tiles"]))


if __name__ == "__main__":
    unittest.main()

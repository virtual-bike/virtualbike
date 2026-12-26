"""Offline coverage of the public CLI and global tile pipeline."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
from build import main
from global_tiles import Frame, Tiles
from sources import Sources
from worldwide import prepare, road_profile


class Worldwide(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = Sources(self.root / "cache", True)
        self.points = [
            (151.21, -33.86, 40),
            (151.212, -33.86, 44),
            (151.212, -33.862, 46),
            (151.21, -33.862, 43),
            (151.21, -33.86, 40),
        ]
        self.gpx = self.root / "sydney.gpx"
        self.gpx.write_text(
            '<gpx xmlns="http://www.topografix.com/GPX/1/1"><rte>'
            + "".join(
                f'<rtept lon="{x}" lat="{y}"><ele>{h}</ele></rtept>' for x, y, h in self.points
            )
            + "</rte></gpx>"
        )

    def build(self, loop, source, *extra):
        output = self.root / "world"
        args = [
            "builder",
            *source,
            "--output",
            str(output),
            "--offline",
            "--cache",
            str(self.db.cache),
            *extra,
        ]
        with (
            patch("sys.argv", args),
            patch("builtins.print"),
            patch("requests.Session.get", side_effect=AssertionError("network")),
        ):
            main(loop)
        world = json.loads((output / "world.json").read_text())
        self.assertNotIn("Seattle", json.dumps(world))
        return world, json.loads((output / "roads.json").read_text())

    def test_open_segment_tracks_grade_without_a_map_service(self):
        world, roads = self.build(
            False,
            ["--gpx", str(self.gpx)],
            "--start-km",
            "0.02",
            "--length-km",
            "0.1",
            "--provider",
            "track",
        )
        self.assertEqual(world["name"], "sydney")
        self.assertGreater(world["origin"]["longitudeDeg"], 151.21)
        edge = next(iter(roads["edges"].values()))
        self.assertNotEqual(edge["from"], edge["to"])
        self.assertAlmostEqual(edge["samples"][-1][0], 100, delta=0.1)
        self.assertGreater(edge["samples"][-1][2] - edge["samples"][0][2], 1)

    def test_closed_rwgps_route_from_local_cache(self):
        (self.db.cache / "rwgps-123.json").write_text(
            json.dumps({"name": "Sydney", "points": self.points})
        )
        world, roads = self.build(True, ["--rwgps", "123"], "--provider", "track")
        self.assertEqual(world["name"], "Sydney")
        edge = next(iter(roads["edges"].values()))
        self.assertEqual(edge["from"], edge["to"])
        self.assertEqual(edge["samples"][-1][1:], edge["samples"][0][1:])
        self.assertGreater(edge["samples"][-1][0], 750)

    def test_global_tiles_and_missing_altitudes(self):
        def heights(_self, x, z):
            return 90 + x * 0.03

        import shapely as shp

        def features(_self, bounds):
            return iter(
                [
                    ("water", {}, shp.box(40, 40, 100, 100)),
                    ("building", {"render_height": 12}, shp.box(20, 30, 35, 45)),
                    ("forest", {}, shp.box(-80, 0, -10, 80)),
                    (
                        "transportation_name",
                        {"name": "High Road"},
                        shp.LineString([(0, 1), (400, 1)]),
                    ),
                ]
            )

        self.gpx.write_text(
            '<gpx><trk><trkseg><trkpt lat="-33.86" lon="151.21"/><trkpt lat="-33.86" lon="151.212"/></trkseg></trk></gpx>'
        )
        with patch.object(Tiles, "heights", heights), patch.object(Tiles, "features", features):
            w, roads = self.build(False, ["--gpx", str(self.gpx)])
        env = w["environment"]
        self.assertTrue(env["mappedWater"])
        self.assertEqual(env["roadNames"][0]["name"], "High Road")
        self.assertIn("Mapzen", w["origin"]["verticalDatum"])
        data = [json.loads((self.root / "world" / t["path"]).read_text()) for t in env["tiles"]]
        self.assertEqual(sum(len(t["buildings"]) for t in data), 1)
        self.assertTrue(any(8 in t["cover"] for t in data))
        samples = next(iter(roads["edges"].values()))["samples"]
        self.assertGreater(samples[-1][2] - samples[0][2], 4)

    def test_seam_crossing_and_projection_in_both_hemispheres(self):
        for lon, lat in [(179.999, 0), (-179.999, -15), (151.21, -33.86), (2.29, 48.86)]:
            f = Frame(lon, lat)
            x, z = np.array([-600.0, 300.0]), np.array([150.0, -550.0])
            u, v = f.xyz(x, z, 14)
            self.assertLess(np.ptp(u), 1)
            np.testing.assert_allclose(f.local(u, v, 14), (x, z), atol=1e-5)
        _, d, line, _ = prepare([(179.999, 0), (-179.999, 0)], 0, None, False)
        self.assertAlmostEqual(d[-1], 222.64, delta=0.1)
        self.assertGreater(line[-1, 0], 222)

    def test_reject_open_loops_missing_elevation_and_cache_misses(self):
        with self.assertRaisesRegex(ValueError, "within 10"):
            prepare(self.points[:-1], 0, None, True)
        with self.assertRaisesRegex(ValueError, "outside track"):
            prepare(self.points, 1000, 100, False)
        _, d, line, h = prepare([p[:2] for p in self.points], 0, None, True)
        with self.assertRaisesRegex(ValueError, "elevations missing"):
            road_profile(d, line, h, None, "track", True)
        with patch.object(self.db.http, "get", side_effect=AssertionError("network")):
            t = Tiles(self.db, Frame(29, -1))
            with self.assertRaisesRegex(ValueError, "Missing cached"):
                t.heights(*line.T)
            with self.assertRaisesRegex(ValueError, "Cache missing"):
                list(t.features((0, 0, 300, 300)))


if __name__ == "__main__":
    unittest.main()

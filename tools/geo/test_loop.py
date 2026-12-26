"""Synthetic tests for the full-loop pipeline. No downloads or credentials required."""

import tempfile
import unittest

import numpy as np
import shapely as shp
from build import SIZE, WIDTH, road_names
from loop import (
    bridge_spans,
    close_lap,
    corridor,
    dem_window,
    local,
    repair_profile,
    road_network,
)
from osm import cached_extract, height
from sources import Sources


class LakeLoop(unittest.TestCase):
    def test_batched_corridor_uses_shared_cell_grid(self):
        origin = np.array([551030, 5271127])
        path = shp.LineString(
            [origin, origin + [2500, 200], origin + [2500, 4200], origin + [0, 4200], origin]
        )
        cells = set()
        for box, tiles in corridor(path, origin):
            self.assertLessEqual(len(tiles), 16)
            x0, z0, x1, z1 = local(dem_window(box), origin)
            for x, z in tiles:
                self.assertNotIn((x, z), cells)
                self.assertTrue(x0 < x < x + SIZE < x1 and z0 < z < z + SIZE < z1)
                cells.add((x, z))
        for d in np.arange(0, path.length, 40):
            p = path.interpolate(d)
            e = (p.x - origin[0]) // SIZE * SIZE
            s = (origin[1] - p.y) // SIZE * SIZE
            self.assertIn((e, s), cells)
        self.assertNotIn((1280, -1920), cells)

    def test_lap_removes_duplicated_out_and_back(self):
        xy = np.array([[0, 0], [0, 12], [120, 12], [120, 200], [0, 200], [0, 12], [0, -4]])
        expected = xy[1:-1]
        np.testing.assert_array_equal(close_lap(xy), expected)

    def test_bridge_alignment_and_distance(self):
        x = np.arange(0, 200, 2.0)
        samples = np.column_stack((x, x, x * 0.1, np.zeros_like(x)))
        bridges = np.array(
            [shp.LineString([(25, 0), (55, 0)]), shp.LineString([(100, -40), (100, 40)])]
        )
        spans = bridge_spans(samples, bridges)
        self.assertEqual(len(spans), 1)
        self.assertAlmostEqual(spans[0]["startM"], 20.1)
        self.assertAlmostEqual(spans[0]["endM"], 60.3)

    def test_profile_interpolates_water_depression(self):
        d = np.arange(0, 2000, 2.0)
        raw = np.full_like(d, 21.0)
        raw[480:520] = 4.98
        repaired, mask = repair_profile(d, raw, 4.98)
        self.assertTrue(mask[480:520].all())
        np.testing.assert_allclose(repaired, 21)
        with self.assertRaisesRegex(ValueError, "anchors"):
            repair_profile(d, raw * 0, 4.98)

    def test_trail_splits_keep_every_point_and_close_lap(self):
        x = np.arange(0, 600, 2.0)
        samples = np.column_stack((x, x, np.sin(x / 25).round(3), x * 0))
        samples[-1, 1:] = samples[0, 1:]
        path = shp.LineString([(120, 0), (400, 0)])
        original = samples.copy()
        network = road_network(samples, [("Burke-Gilman Trail", path)])
        np.testing.assert_array_equal(samples, original)
        widths = []
        stitched = []
        start = "start"
        for edge in network["edges"].values():
            self.assertEqual(edge["from"], start)
            start = edge["to"]
            segment = np.array(edge["samples"])
            self.assertEqual(segment[0, 0], 0)
            self.assertTrue((np.diff(segment[:, 0]) > 0).all())
            self.assertEqual(edge["samples"][-1][1:], network["nodes"][start])
            if stitched:
                segment[:, 0] += stitched[-1][-1, 0]
                segment = segment[1:]
            stitched.append(segment)
            widths.append(edge["widthM"])
        self.assertEqual(start, "start")
        self.assertEqual(min(widths), 3.4)
        self.assertEqual(max(widths), WIDTH)
        self.assertLess(np.max(abs(np.diff(widths))), 0.5)
        np.testing.assert_allclose(np.vstack(stitched), original)
        self.assertEqual(len(road_network(samples, [])["edges"]), 1)
        self.assertEqual(
            road_names(samples, [("68th Avenue NE", path)])[0]["name"], "68th Avenue NE"
        )

    def test_osm_extract_and_heights(self):
        self.assertEqual(height({"height": "32 ft"}), 9.75)
        self.assertEqual(height({"height": "12 m", "building:levels": "2"}), 12)
        self.assertEqual(height({"building:levels": "3"}), 9.45)
        self.assertIsNone(height({"height": "unknown"}))
        with tempfile.TemporaryDirectory() as tmp, self.assertRaisesRegex(ValueError, "missing"):
            cached_extract(Sources(tmp, True))

import unittest
from audit import osm_geometry, osm_property


class GeometryTest(unittest.TestCase):
    def setUp(self):
        points = [(15, 59), (15.01, 59), (15.01, 59.01), (15, 59.01)]
        self.nodes = [dict(type="node", id=i, lon=x, lat=y)
                      for i, (x, y) in enumerate(points, 1)]
        self.way = dict(type="way", id=10, nodes=[1, 2, 3, 4, 1])
        self.elements = self.nodes + [self.way]

    def test_equal_areas(self):
        relation = dict(type="relation", id=20,
                        members=[dict(type="way", ref=10, role="outer")])
        _, area = osm_geometry(self.elements, 10, "way")
        _, boundary = osm_geometry(self.elements + [relation], 20)
        self.assertTrue(area.equals(boundary))

    def test_open_way(self):
        self.way["nodes"].pop()
        with self.assertRaises(ValueError):
            osm_geometry(self.elements, 10, "way")

    def test_line(self):
        self.way["tags"] = {"area": "no"}
        with self.assertRaises(ValueError):
            osm_geometry(self.elements, 10, "way")

    def test_crossing(self):
        self.way["nodes"] = [1, 3, 2, 4, 1]
        with self.assertRaises(ValueError):
            osm_geometry(self.elements, 10, "way")

    def test_both_claims(self):
        with self.assertRaises(ValueError):
            osm_property({"P402": [{"rank": "normal"}], "P10689": [{"rank": "normal"}]})

    def test_obsolete_relation(self):
        self.assertEqual(osm_property({"P402": [{"rank": "deprecated"}],
                                       "P10689": [{"rank": "normal"}]}), "P10689")

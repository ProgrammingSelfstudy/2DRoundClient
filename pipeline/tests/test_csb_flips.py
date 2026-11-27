from pathlib import Path
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from apply_csb_flips import merge  # noqa: E402


def node(name, cls="Sprite", children=(), flip=None):
    n = {"class": cls, "name": name, "children": list(children)}
    if flip:
        n["flip"] = flip
    return n


class CsbFlips(unittest.TestCase):
    def test_copies_flips_where_the_trees_line_up(self):
        original = node("root_wnd", "Node", [node("top", "Panel", [node("Sprite_16"), node("Sprite_17", flip=[1, 0])]),
                                             node("tab_btn_2", "Button", [node("title", "Text")], flip=[1, 0])])
        layout = node("root_wnd", "Node", [node("top", "Panel", [node("Sprite_16"), node("Sprite_17")]),
                                           node("tab_btn_2", "Button", [node("title", "Text")])])
        report = []
        self.assertEqual(merge(layout, original, "x", report), 2)
        self.assertEqual(report, [])
        self.assertNotIn("flip", layout["children"][0]["children"][0])
        self.assertEqual(layout["children"][0]["children"][1]["flip"], [1, 0])
        self.assertEqual(layout["children"][1]["flip"], [1, 0])
        self.assertNotIn("flip", layout["children"][1]["children"][0])
        self.assertEqual(merge(layout, original, "x", report), 0, "a second pass changes nothing")

    def test_a_dropped_node_falls_back_to_unique_names_and_a_mismatch_is_reported(self):
        original = node("root_wnd", "Node", [node("a"), node("b", flip=[0, 1]), node("c", flip=[1, 0])])
        layout = node("root_wnd", "Node", [node("c"), node("b")])  # a build script removed "a" and reordered
        report = []
        self.assertEqual(merge(layout, original, "x", report), 2)
        self.assertEqual([child.get("flip") for child in layout["children"]], [[1, 0], [0, 1]])
        other = node("root_wnd", "Node", [node("renamed")])
        self.assertEqual(merge(other, node("root_wnd", "Node", [node("b", flip=[1, 0])]), "x", report), 0)
        self.assertEqual(len(report), 1)


if __name__ == "__main__":
    unittest.main()

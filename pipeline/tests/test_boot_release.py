import hashlib
import json
from pathlib import Path
import sys
import unittest
from tempfile import TemporaryDirectory

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from prepare_h5_release import LAYOUT, LOGIN_IMAGES, add, blob, image_bytes, json_bytes, login_manifest


class BootManifestTest(unittest.TestCase):
    def test_sliced_atlas_preserves_pixels_rotation_and_layout_dependencies(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            files = {}
            image = Image.new("RGBA", (10, 12), (40, 24, 180, 255))
            image.putpixel((3, 4), (81, 15, 94, 255))
            for name in (*LOGIN_IMAGES, "ui/atlas.webp"):
                add(root, files, name, image_bytes(image))
            frame = dict(x=3, y=4, w=3, h=2, rotated=True, sw=8, sh=6, ox=2, oy=-1)
            add(root, files, "ui/atlas.json", json_bytes({"texture":"ui/atlas.webp","frames":{"button":frame}}))
            add(root, files, LAYOUT, json_bytes({"res":[{"atlas":"ui/atlas.json","path":"button"}],"children":[]}))
            digest = login_manifest(root, {"version":"test","files":files})
            raw = (root / "manifest.boot.json").read_bytes()
            self.assertEqual(hashlib.sha256(raw).hexdigest(), digest)
            boot = json.loads(raw)["files"]
            def load(name):
                return json.loads(blob(root, boot[name]).read_bytes())
            cropped = load(load(LAYOUT)["res"][0]["atlas"])
            meta = cropped["frames"]["button"]
            self.assertEqual({**meta, "x":3,"y":4}, frame)
            with Image.open(blob(root, boot[cropped["texture"]])) as packed:
                a, b = meta["x"], meta["y"]
                self.assertEqual(packed.crop((a,b,a+2,b+3)).tobytes(), image.crop((3,4,5,7)).convert(packed.mode).tobytes())
            self.assertEqual(len(boot), 5)
            self.assertNotIn("ui/atlas.webp", boot)

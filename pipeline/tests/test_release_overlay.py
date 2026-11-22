import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


class ReleaseOverlayVersion(unittest.TestCase):
    def test_version_can_match_server_config_without_renaming_the_output(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            base, fragment, tables = (root / name for name in ("base", "fragment", "tables"))
            for source in (base, fragment, tables):
                source.mkdir()
            base_manifest = base / "manifest.web.json"
            base_contents = '{"version":"dev54","files":{}}'
            base_manifest.write_text(base_contents)
            (fragment / "manifest.web.json").write_text('{"version":"fragment","files":{}}')
            script = Path(__file__).resolve().parents[1] / "apply_release_overlay.py"

            for suffix, options, version in (("dev54-growth", ["--version", "dev54"], "dev54"), ("dev55", [], "dev55")):
                with self.subTest(output=suffix):
                    output = root / suffix
                    result = subprocess.run(
                        [sys.executable, str(script), str(base), str(fragment), str(tables), str(output), *options],
                        check=True, capture_output=True, text=True,
                    )
                    self.assertEqual(json.loads((output / "manifest.web.json").read_text())["version"], version)
                    self.assertEqual(json.loads(result.stdout)["version"], version)
                    self.assertEqual(base_manifest.read_text(), base_contents)

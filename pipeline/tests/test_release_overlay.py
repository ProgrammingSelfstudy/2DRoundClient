import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


class ReleaseOverlayVersion(unittest.TestCase):
    def test_retired_art_cannot_be_kept_from_the_base_or_added_back_by_an_overlay(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            base, fragment, tables, output = (root / name for name in ("base", "fragment", "tables", "release"))
            for source in (base, fragment, tables):
                source.mkdir()
            art = {
                base: ("ui/startower/exterior.webp", "ui/startower/depths.webp", "bg/battle/10008/campaign_ground.webp"),
                fragment: ("ui/startower/submarine.webp", "bg/battle/10008/campaign_ground.webp"),
            }
            for source, paths in art.items():
                (source / "manifest.web.json").write_text(json.dumps({"files": dict.fromkeys(paths, {})}))
            script = Path(__file__).resolve().parents[1] / "apply_release_overlay.py"
            subprocess.run(
                [sys.executable, str(script), str(base), str(fragment), str(tables), str(output), "--preserve-existing"],
                check=True, capture_output=True, text=True,
            )
            self.assertEqual(json.loads((output / "manifest.web.json").read_text())["files"], {})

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

    def test_preserving_existing_layouts_only_installs_missing_entries(self):
        def blob(root, source, body):
            digest = hashlib.sha256(body).hexdigest()[:20]
            name = root / "f" / digest[:2] / (digest + ".json")
            name.parent.mkdir(parents=True)
            name.write_bytes(body)
            return {"hash": digest, "bytes": len(body), "ext": "json", "src": source}

        with TemporaryDirectory() as directory:
            root = Path(directory)
            base, fragment, tables, output = (root / name for name in ("base", "fragment", "tables", "release"))
            tables.mkdir()
            existing = "layouts/common/common_alert.json"
            recovered = "layouts/battle/battle_resources_collect.json"
            styled = blob(base, "common/common_alert.csb", b'{"fill":[0,0,0,216]}')
            raw = blob(fragment, "common/common_alert.csb", b"{}")
            collect = blob(fragment, "battle/battle_resources_collect.csb", b'{"name":"collect"}')
            for path, files in ((base, {existing: styled}), (fragment, {existing: raw, recovered: collect})):
                (path / "manifest.web.json").write_text(json.dumps({"version": "dev54", "files": files}))
            script = Path(__file__).resolve().parents[1] / "apply_release_overlay.py"
            subprocess.run(
                [sys.executable, str(script), str(base), str(fragment), str(tables), str(output), "--version", "dev54", "--preserve-existing"],
                check=True, capture_output=True, text=True,
            )
            manifest = json.loads((output / "manifest.web.json").read_text())
            self.assertEqual(manifest["files"], {existing: styled, recovered: collect})
            self.assertEqual(manifest["version"], "dev54")

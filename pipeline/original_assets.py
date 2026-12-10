"""Locate inputs for overlays built from either supported APK recovery layout."""
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

TABLES = "ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"


def recovered_root(original):
    for root in (original, original / "base_decompiled"):
        if (root / "resources/restored-paths.csv").is_file() and (root / "lua/restored" / TABLES).is_dir():
            return root
    return None


class OriginalAssets:
    def __init__(self, original):
        self.original = original
        self.recovered = recovered_root(original)
        if self.recovered is not None:
            self.lua = self.recovered / "lua/restored" / TABLES
            self.resources = self.recovered / "resources/restored"
        else:
            legacy = original / "outputs"
            tools = legacy / "recovery-tools"
            metadata = legacy / "decrypted-assets/manifest.json"
            if not (tools / "resource_hash.py").is_file() or not metadata.is_file():
                raise FileNotFoundError("Supply base_decompiled (or its parent) or a legacy recovery with outputs/: " + str(original))
            sys.path.insert(0, str(tools))
            from resource_hash import resource_hash

            self.hash_path = resource_hash
            self.resources = legacy / "apk-extracted/assets/HASH"
            self.lua = legacy / "readable-source/lua" / TABLES
            self.decoded = {
                Path(row["source"]).stem: row
                for row in json.loads(metadata.read_text())
                if row.get("status") == "decoded"
            }

    def file(self, source):
        if self.recovered is not None:
            path = Path(source)
            if path.is_absolute() or ".." in path.parts:
                raise ValueError("Invalid recovered resource path: " + source)
            return self.resources / path
        digest = self.hash_path(source)
        return self.resources / digest[0] / (digest + Path(source).suffix)

    def image(self, source):
        if self.recovered is not None:
            from PIL import Image

            path = self.file(source)
            if not path.is_file():
                return None
            data = path.read_bytes()
            try:
                with Image.open(io.BytesIO(data)) as image:
                    extension = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp", "GIF": "gif"}.get(image.format)
                    if extension is None:
                        return None
                    image.load()
            except (OSError, ValueError):
                return None
            return data, extension

        entry = self.decoded.get(self.hash_path(source))
        if not entry:
            return None
        path = self.original / entry["decoded"]
        if path.is_file():
            return path.read_bytes(), path.suffix[1:]
        archive = self.original.parent / "decrypted-images.zip"
        if not archive.is_file():
            return None
        with zipfile.ZipFile(archive) as images:
            try:
                data = images.read("decoded/" + path.name)
            except KeyError:
                return None
        if hashlib.sha256(data).hexdigest() != entry["decoded_sha256"]:
            raise ValueError("Decoded image differs from the recovery manifest: " + source)
        return data, path.suffix[1:]

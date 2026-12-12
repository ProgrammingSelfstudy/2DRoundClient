#!/usr/bin/env python3
"""Stage an immutable H5 release with sea-prison art and a compact login manifest."""
import argparse
from collections import defaultdict
import hashlib
from io import BytesIO
import json
import os

from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image
from apply_release_overlay import build as overlay
from build_star_tower_ui import PRISON_ART

LAYOUT = "layouts/login/user_panel.json"
LOGIN_IMAGES = ("boot/first_loading_bg.webp", "boot/txt_cn_logo.webp")


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def blob(directory, entry):
    return directory / "f" / entry["hash"][:2] / (entry["hash"] + "." + entry["ext"])


def add(directory, files, key, data, **metadata):
    entry = {"hash": hashlib.sha256(data).hexdigest(), "ext": key.rsplit(".", 1)[1], "bytes": len(data), **metadata}
    path = blob(directory, entry)
    path.parent.mkdir(exist_ok=True, parents=True)
    if not path.exists():
        path.write_bytes(data)
    files[key] = entry


def image_bytes(image):
    out = BytesIO()
    image.save(out, "WEBP", lossless=True, exact=True)
    return out.getvalue()


def atlas_slice(directory, source_files, files, key, names, stem):
    atlas = json.loads(blob(directory, source_files[key]).read_bytes())
    frames = {}
    tiles = []
    with Image.open(blob(directory, source_files[atlas["texture"]])) as image:
        for name in sorted(names):
            meta = atlas["frames"][name]
            w, h = (meta["h"], meta["w"]) if meta["rotated"] else (meta["w"], meta["h"])
            x, y = meta["x"], meta["y"]
            # Preserve the atlas border for bilinear filtering.
            box = (x - 1, y - 1, x + w + 1, y + h + 1)
            tiles.append((name, image.crop(box).convert("RGBA"), meta))
    width = sum(tile.width for _, tile, _ in tiles)
    height = max(tile.height for _, tile, _ in tiles)
    packed = Image.new("RGBA", (width, height))
    left = 0
    for name, tile, meta in tiles:
        packed.paste(tile, (left, 0))
        frames[name] = {**meta, "x": left + 1, "y": 1}
        left += tile.width
    add(directory, files, stem + ".webp", image_bytes(packed), w=width, h=height)
    add(directory, files, stem + ".json", json_bytes({"texture": stem + ".webp", "size": [width, height], "frames": frames}))


def city_atlas(directory, full):
    key = "ui/common/common.json"
    names = {"common_1031.png", "common_1032.png"}
    def collect(node):
        names.update(ref["path"] for ref in node.get("res", ()) if ref.get("atlas") == key)
        for child in node.get("children", ()):
            collect(child)
    for layout in ("mainui_view", "function_icon_left", "function_icon_right"):
        entry = full["files"].get(f"layouts/mainui/{layout}.json")
        if entry:
            collect(json.loads(blob(directory, entry).read_bytes()))
    atlas_slice(directory, full["files"], full["files"], key, names, "boot/city-common")


def login_manifest(directory, full):
    files = {name: full["files"][name] for name in LOGIN_IMAGES}
    def read(logical):
        return json.loads(blob(directory, full["files"][logical]).read_bytes())
    layout = read(LAYOUT)
    uses = defaultdict(list)
    def collect(node):
        for resource in node.get("res", ()):
            if resource.get("atlas"):
                uses[resource["atlas"]].append(resource)
            elif resource.get("image"):
                key = resource["image"]
                files[key] = full["files"][key]
        for child in node.get("children", ()):
            collect(child)
    collect(layout)
    for index, (key, refs) in enumerate(sorted(uses.items())):
        stem = f"boot/login-controls-{index}"
        atlas_slice(directory, full["files"], files, key, {ref["path"] for ref in refs}, stem)
        for ref in refs:
            ref["atlas"] = stem + ".json"
    add(directory, files, LAYOUT, json_bytes(layout))
    body = json_bytes({"version": full["version"], "files": files})
    (directory / "manifest.boot.json").write_bytes(body)
    return hashlib.sha256(body).hexdigest()


def build(base, output, version):
    if output.exists():
        raise ValueError(f"Output release already exists: {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as tmp:
        work = Path(tmp)
        fragment = work / "art"
        tables = work / "tables"
        tables.mkdir()
        files = {}
        for key, path in sorted(PRISON_ART.items()):
            with Image.open(path) as image:
                add(fragment, files, key, path.read_bytes(), w=image.width, h=image.height, group="star-tower-ui")
        (fragment / "manifest.web.json").write_bytes(json_bytes({"files": files}))
        staged = work / "release"
        overlay(base, fragment, tables, staged, version=version, report=False)
        manifest_path = staged / "manifest.web.json"
        full = json.loads(manifest_path.read_bytes())
        city_atlas(staged, full)
        raw = json_bytes(full)
        manifest_path.write_bytes(raw)
        boot_hash = login_manifest(staged, full)
        metadata = {"version": version, "manifest_hash": hashlib.sha256(raw).hexdigest(), "boot_manifest_hash": boot_hash}
        os.rename(staged, output)
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--version", help="Defaults to the output directory name.")
    args = parser.parse_args()
    print(json.dumps(build(args.base.resolve(), args.output.resolve(), args.version or args.output.name)))

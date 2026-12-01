#!/usr/bin/env python3
"""Build a focused UI overlay from original APK resources; never mutate an existing release.

Usage: build_campaign_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
The feature resource manifests and table exporters live beside this script.
"""
import hashlib
import importlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import NamedTuple

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from csb_tree import tree
from build_release import atlas_json
from skel_to_json import convert, convert_json
from lua_ui_data import table, Literal


class ImageThumbnailFallback(NamedTuple):
    """Use a verified alternate image as a thumbnail when the primary is absent."""

    primary: str
    source: str
    size: tuple[int, int]


def campaign_tables(lua):
    src = (lua / "dungeon_data.lua").read_text()
    chapters = table(lua / "dungeon_data.lua", "Config.DungeonData.data_drama_world_info")[0]
    raw = table(lua / "dungeon_data.lua", "Config.DungeonData.data_drama_dungeon_info_table")
    stages = {}
    for key, literal in raw.items():
        r = Literal(literal).value()
        stages[key] = {"name": r[0], "mode": r[1], "chapter": r[2], "pos": r[11], "id": int(key)}
    stronger = {name: table(lua / "stronger_data.lua", "Config.StrongerData." + name) for name in
                ("data_stronger_two", "data_resource_one", "data_resource_two", "data_recommand", "data_problem")}
    world = table(lua / "world_lev_data.lua", "Config.WorldLevData.data_const")
    return {"tables/campaign_ui.json": {"chapters": chapters, "stages": stages, "world": world}, "tables/stronger_ui.json": stronger}


def campaign_inputs(lua):
    layouts = ["common/common_window.csb", "common/common_window_tab.csb", "battledrama/battle_drama_map_windows.csb", "battledrama/battle_drama_qingbao_node.csb"]
    resources = ["resource/stronger/stronger.plist", "resource/battledrop/battledrop.plist"]
    models = []
    tables = campaign_tables(lua)
    for feature in ("task", "hallows", "voyage"):
        spec = json.loads((Path(__file__).parent / (feature + "_ui_resources.json")).read_text())
        layouts += spec.get("layouts", [])
        resources += spec.get("resources", [])
        models += spec.get("models", [])
        tables.update(importlib.import_module(feature + "_ui_tables").tables(lua))
    for chapter in tables["tables/campaign_ui.json"]["chapters"]:
        resources.append(f"resource/bigbg/battle_bg/{chapter['map_id']}/blayer/small_map.jpg")
    return layouts, resources, [(name, None) for name in models], tables


def build(original, base, output, *, inputs=campaign_inputs, group="campaign-ui", layout_styles=False, artwork=None):
    import plistlib
    from PIL import Image, ImageOps
    sys.path.insert(0, str(original / "outputs/recovery-tools"))
    from resource_hash import resource_hash
    assert not output.exists(), f"Output already exists: {output}"
    output.mkdir(parents=True)
    raw = original / "outputs/apk-extracted/assets/HASH"
    old = json.loads((base / "manifest.web.json").read_text())
    known = {v["src"]: k for k, v in old["files"].items() if "src" in v and not v.get("thumbnail")}
    decoded = {Path(r["source"]).stem: r for r in json.loads((original / "outputs/decrypted-assets/manifest.json").read_text()) if r.get("status") == "decoded"}
    files, seen, missing = {}, set(), []
    lua = original / "outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
    layouts, resources, models, tables = inputs(lua)
    thumbnails = {entry.primary: entry for entry in resources if isinstance(entry, ImageThumbnailFallback)}

    def original_file(source):
        h = resource_hash(source)
        return raw / h[0] / (h + Path(source).suffix)

    def decoded_image(source):
        entry = decoded.get(resource_hash(source))
        if not entry:
            return None
        path = original / entry["decoded"]
        if path.is_file():
            return path.read_bytes(), path.suffix[1:]
        archive = original.parent / "decrypted-images.zip"
        if not archive.is_file():
            return None
        with zipfile.ZipFile(archive) as images:
            try:
                data = images.read("decoded/" + path.name)
            except KeyError:
                return None
        assert hashlib.sha256(data).hexdigest() == entry["decoded_sha256"], source
        return data, path.suffix[1:]

    def put(logical, body, ext, source, **info):
        full_digest = hashlib.sha256(body).hexdigest()
        previous = old["files"].get(logical)
        if previous and previous["bytes"] == len(body) and full_digest.startswith(previous["hash"]):
            return
        digest = full_digest[:20]
        dest = output / "f" / digest[:2] / (digest + "." + ext)
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(body)
        files[logical] = {"hash": digest, "bytes": len(body), "ext": ext, "group": group, "src": source, **info}

    def image_path(source):
        if source in known:
            return known[source]
        if source.startswith("resource/bigbg/battle_bg/"):
            bits = source.split("/")
            return "bg/battle/" + bits[3] + "/" + Path(source).stem + ".webp"
        if source.startswith("resource/bigbg/"):
            return "bg/" + source[len("resource/bigbg/"):].rsplit(".", 1)[0] + ".webp"
        if source.startswith("resource/item/"):
            return "icons/item/" + Path(source).stem + ".webp"
        if source.startswith("resource/headicon/"):
            return "icons/head/" + Path(source).stem + ".webp"
        if source.startswith("resource/functionicon/"):
            return "icons/function/" + Path(source).stem + ".webp"
        if source.startswith("resource/skillicon/"):
            return "icons/skill/" + Path(source).stem + ".webp"
        return "ui/" + source.removeprefix("resource/").rsplit(".", 1)[0] + ".webp"

    def resource(source):
        if not source or source.startswith("Default/"):
            return ""
        if source.startswith("sound/") and source.endswith(".mp3"):
            path = original_file(source)
            if not path.is_file():
                missing.append(source)
                return ""
            put(source, path.read_bytes(), "mp3", source)
            return source
        logical = ("ui/" + source[len("resource/"):].rsplit(".", 1)[0] + ".json") if source.endswith(".plist") else image_path(source)
        if source in known:
            return known[source]
        fallback = thumbnails.get(source)
        if fallback and logical in old["files"]:
            return logical
        if source in seen:
            return logical
        seen.add(source)
        path = original_file(source)
        if source.endswith(".plist"):
            if not path.exists():
                missing.append(source)
                return ""
            pl = plistlib.loads(path.read_bytes())
            tex = str(Path(source).parent / pl["metadata"]["textureFileName"])
            texture = resource(tex)
            image = decoded_image(tex)
            assert image, tex
            size = list(Image.open(io.BytesIO(image[0])).size)
            put(logical, json.dumps(atlas_json(pl, texture, size), separators=(",", ":")).encode(), "json", source)
        else:
            original_source = source
            image = decoded_image(original_source)
            if image is None and fallback:
                original_source = fallback.source
                image = decoded_image(original_source)
                if image:
                    with Image.open(io.BytesIO(image[0])) as photo:
                        fitted = ImageOps.pad(photo.convert("RGBA"), fallback.size, Image.Resampling.LANCZOS,
                                              color=(0, 0, 0, 0))
                    body = io.BytesIO()
                    fitted.save(body, "WEBP", lossless=True)
                    image = body.getvalue(), "webp"
            if not image:
                missing.append(source)
                return ""
            data, ext = image
            with Image.open(io.BytesIO(data)) as decoded_picture:
                width, height = decoded_picture.size
            info = {"w": width, "h": height}
            if original_source != source:
                info["thumbnail"] = True
            put(logical, data, ext, original_source, **info)
        return logical

    def layout(suffix):
        suffix = suffix.removeprefix("SI4YKjtXKGfkpPZhfeZcJEE6b4gGZbox/")
        source = "SI4YKjtXKGfkpPZhfeZcJEE6b4gGZbox/" + suffix.removesuffix(".csb") + ".csb"
        n = tree(original_file(source), styles=layout_styles)
        def rewrite(row):
            for ref in row["res"]:
                # A Text node can carry a bare editor texture name in its font field.
                # Only qualified image paths and atlas references identify render assets.
                ref["atlas"] = resource(ref["plist"]) if ref["plist"] else ""
                text_placeholder = row["class"] == "Text" and "/" not in ref["path"] and ref["path"].endswith(".png")
                ref["image"] = "" if ref["plist"] or text_placeholder else resource(ref["path"])
            for child in row["children"]:
                rewrite(child)
        rewrite(n)
        put("layouts/" + suffix.removesuffix(".csb") + ".json", json.dumps(n, ensure_ascii=False, separators=(",", ":")).encode(), "json", source)

    def model(name, requested_action):
        folder = "v9o8qm1Y40cbOAlh6LDp0kMDi5CzXlsO/" + name + "/"
        kind = "fx" if name.startswith(("E", "e_")) else "hero"
        prefix = "spine/" + kind + "/" + name + "/"
        actions = (requested_action,) if requested_action else ("action", "stand2", "show", "action1", "action2")
        for act in actions:
            if prefix + act + ".atlas" in old["files"] and prefix + act + ".json" in old["files"]:
                continue
            a = folder + act + ".atlas"
            if not original_file(a).exists():
                if requested_action:
                    raise FileNotFoundError(a)
                continue
            source = next((folder + act + ext for ext in (".skel", ".json") if original_file(folder + act + ext).exists()), None)
            if not source:
                if requested_action:
                    raise FileNotFoundError(folder + act + ".skel or .json")
                continue
            body = original_file(source).read_bytes()
            data = convert(body) if source.endswith(".skel") else convert_json(body)
            atlas = original_file(a).read_bytes()
            pages = [s.strip() for s in atlas.decode().splitlines() if s.strip().lower().endswith(".png")]
            assert pages, a
            images = {page: decoded_image(folder + page) for page in pages}
            not_found = [folder + page for page, image in images.items() if not image]
            if not_found:
                if requested_action:
                    raise FileNotFoundError(", ".join(not_found))
                missing.extend(not_found)
                continue
            for page, image in images.items():
                put(prefix + page.removesuffix(".png") + ".webp", *image, folder + page)
            put(prefix + act + ".atlas", atlas, "atlas", a)
            put(prefix + act + ".json", json.dumps(data, separators=(",", ":")).encode(), "json", source)

    for p in dict.fromkeys(layouts):
        layout(p)
    for source in dict.fromkeys(entry.primary if isinstance(entry, ImageThumbnailFallback) else entry for entry in resources):
        resource(source)
    for name, action in dict.fromkeys(models):
        model(name, action)
    for logical, image in (artwork or {}).items():
        with Image.open(image) as art:
            put(logical, image.read_bytes(), "webp", image.relative_to(Path(__file__).parent).as_posix(), w=art.width, h=art.height)
    for logical, data in tables.items():
        put(logical, json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), "json", "recovered-lua-ui-config")
    (output / "missing-original-resources.json").write_text(json.dumps(sorted(set(missing)), ensure_ascii=False, indent=2))
    (output / "manifest.web.json").write_text(json.dumps({"version": group, "platform": "web", "files": files}, ensure_ascii=False, separators=(",", ":")))
    print(json.dumps({"files": len(files), "missing": sorted(set(missing))}, ensure_ascii=False))


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]))

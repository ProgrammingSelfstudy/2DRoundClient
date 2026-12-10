#!/usr/bin/env python3
"""Build a release: images, atlas tables and layouts of the chosen groups, every output named by its content hash, plus the manifest.

  python3 pipeline/build_release.py <assets-dir> <version> <group> [group ...] [--original PATH] [--out DIR]

Use --original with base_decompiled (or its parent) to pack directly from its verified resources and Lua tables.
The legacy input uses <assets-dir>/source/{decrypted-images.zip,restored-source} and <assets-dir>/reports/{audit,resmap}.json.
Writes <assets-dir>/build/<version>/f/<hash[:2]>/<hash>.<ext> and <assets-dir>/build/<version>/manifest.web.json.

Three kinds of file, all listed in the manifest under a logical path:
  images   resource/... -> boot/<name>.webp, ui/<dir>/<name>.webp. A png is re-encoded as lossy webp (q85, alpha lossless, see
           docs/reports/GIANTS.md and TEXTURES.md). Existing webp and jpg are copied except for atlases with excluded frames.
  atlases  resource/<dir>/<name>.plist -> ui/<dir>/<name>.json: {texture, size, frames{name: x,y,w,h,rotated,ox,oy,sw,sh}}.
  layouts  a .csb -> layouts/<dir>/<name>.json: the node tree (csb_tree.py), resource references rewritten to logical atlas paths.
Building the hero group uses ffmpeg to clear the obsolete formation card from the shared atlas before WebP encoding.
A group with no naming rule stops the build instead of inventing names.
"""
import argparse
import csv
import hashlib
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from csb_tree import tree  # noqa: E402
from lua_ui_data import table as lua_table  # noqa: E402
from original_assets import OriginalAssets, TABLES, recovered_root  # noqa: E402
from skel_to_json import convert, convert_json  # noqa: E402

LAYOUTS = {"boot": ["login/user_panel.csb", "login/server_panel_view.csb", "login/server_list_item.csb", "login/server_cell.csb"],
           "mainui": ["mainui/mainui_view.csb"],
           "tips": ["tips/skill_tips.csb"],
           "backpack": ["backpack/backpack_window.csb", "backpack/goods_item.csb"],
           "hero": ["hero/hero_bag_window.csb", "hero/hero_main_info_window.csb", "hero/hero_main_tab_train_panel.csb", "hero/hero_main_tab_equip_panel.csb", "hero/hero_tips_attr_panel.csb"], "herolibrary": ["hero/hero_library_main_window.csb", "hero/hero_library_main_item.csb", "hero/hero_library_info_window.csb"], "form": ["hero/form_go_fight_panel.csb"], "battle": ["battle/battle_mvp_view.csb", "battle/battle_fail_view.csb"], "battledrama": ["battle/battle_button_list.csb", "battle/battle_resources_collect.csb", "battledrama/battle_drama_quick_battle_windows.csb", "battledrama/battle_drama_hook_reward_windows.csb"]}  # group -> csb paths (under the recovered csb directory) shipped as layouts


HERO_ATLAS = "resource/hero/hero.plist"
EMPTY_FORMATION_CARD = "hero_info_21.png"
H5_CITY_BUILDINGS = frozenset((1, 3, 4, 5, 7, 8, 10))
MAINUI_AVATAR_RESOURCES = (
    "resource/headcircle/txt_cn_headcircle_0.png",
    "resource/num/battle_num.plist",
    "resource/num/battle_num.png",
)

def group_of(path):
    if path.startswith("resource/login/"):
        return "boot"
    if path.startswith("resource/common/"):
        return "core-base"
    if path.startswith("resource/mainui/") or path in MAINUI_AVATAR_RESOURCES:
        return "mainui"
    if path.startswith("resource/backpack/"):
        return "backpack"
    if path.startswith("resource/centerscene/"):
        return "centerscene"
    if path.startswith("resource/herobag/"):
        return "herobag"
    if path.startswith("resource/hero/"):
        return "hero"
    if path.startswith("resource/skillicon/"):  # the skill pictures of the hero info window's skill page
        return "skillicon"
    if path.startswith("resource/tips/"):  # the tips atlas: the panel background of the hero attribute window
        return "tips"
    if path.startswith("resource/herolibrary/"):  # the hero library (图鉴): its atlas and window pieces
        return "herolibrary"
    if path.startswith("resource/bigbg/partnercard/"):  # a hero's card in the library list: partnercard_<bid>  # NOT in the build command since dev47: the package's cards do not match their heroes (partnercard_10502 "艾斯" is a picture of Luffy); the original downloads the real ones at run time
        return "partnercard"
    if path.startswith("resource/form/"):  # the formation window: formation icons, the slot frames
        return "form"
    if path == "resource/bigbg/bigbg_100.png":  # the formation window's backdrop
        return "bigbg-form"
    if path.startswith("resource/headicon/"):
        return "icons-head"
    if path.startswith("resource/item/"):
        return "icons-item"
    if path.startswith("resource/functionicon/") and path != "resource/functionicon/icon_108.png":
        return "icons-function"
    if path in ("resource/bigbg/bigbg_2.jpg", "resource/bigbg/pattern/pattern_3.png", "resource/bigbg/bigbg_50.png"):  # the backpack window's backdrop and the strip over its paper; the girl of the quick battle window
        return "bigbg-bag"
    if path.startswith("resource/bigbg/hero/"):  # the hero bag's window pictures, set by hero_bag_window.lua over the layout's placeholders
        return "bigbg-hero"
    if path.startswith("resource/battlemvp/"):  # the win window's pictures
        return "battlemvp"
    if path.startswith("resource/levupgrade/"):  # the level-up window's pieces, which the hook reward window shares
        return "levupgrade"
    if path.startswith("resource/battledrama/"):
        return "battledrama"
    if path.startswith("resource/battle/"):
        return "battle"
    m = BATTLE_BG.match(path)  # a battle background: one group per map id, battlebg-10008
    if m:
        return "battlebg-" + m.group(1)
    m = SPINE_DIR.match(path)  # a Spine model: one group per model, named fx-E51130 / hero-H30036 / hero-h_aisilong as bundles.py does
    if m:
        return ("fx-" if m.group(1).startswith(("E", "e_")) else "hero-") + m.group(1)
    return None


BATTLE_BG = re.compile(r"^resource/bigbg/battle_bg/(\d+)/")
SPINE_DIR = re.compile(r"^v9o8qm1Y40cbOAlh6LDp0kMDi5CzXlsO/(E(?:X)?\d+|e_[A-Za-z0-9_]+|[Hh]\d+|[Hh]_[A-Za-z0-9]+)/")
SPINE_BASE = "v9o8qm1Y40cbOAlh6LDp0kMDi5CzXlsO"
SPINE_ACTIONS = [f"action{i}" for i in range(1, 10)] + ["action", "stand2", "hurt", "run", "show", "show2", "show3"]  # the animation files of a model


def spine_logical(path, group, ext):  # v9o8.../E51130/action.skel -> spine/fx/E51130/action.<ext>
    kind = "fx" if group.startswith("fx-") else "hero"
    return f"spine/{kind}/{group.split('-', 1)[1]}/{path.rsplit('/', 1)[-1].rsplit('.', 1)[0]}.{ext}"


def logical_image(path, group):
    name = path.rsplit("/", 1)[-1].rsplit(".", 1)[0] + ".webp"
    if group == "boot":
        return "boot/" + name
    if group == "core-base":
        return "ui/common/" + name
    if group == "mainui":
        return f"ui/{path.split('/')[1]}/{name}"
    if group == "backpack":
        return "ui/backpack/" + name
    if group == "centerscene":
        return "bg/" + name
    if group == "herobag":
        return "ui/herobag/" + name
    if group == "hero":
        return "ui/hero/" + name
    if group == "tips":
        return "ui/tips/" + name
    if group == "skillicon":
        return "icons/skill/" + name
    if group == "herolibrary":
        return "ui/herolibrary/" + name
    if group == "partnercard":
        return "bg/partnercard/" + name
    if group == "form":
        return "ui/form/" + name
    if group == "bigbg-form":
        return "bg/" + name
    if group == "bigbg-bag":
        return "bg/" + name
    if group == "bigbg-hero":
        return "bg/hero/" + name
    if group == "levupgrade":
        return "ui/levupgrade/" + name
    if group == "battlemvp":
        return "ui/battlemvp/" + name
    if group == "battledrama":
        return "ui/battledrama/" + name
    if group == "battle":
        return "ui/battle/" + name
    if group == "icons-head":
        return "icons/head/" + name
    if group == "icons-item":
        return "icons/item/" + name
    if group == "icons-function":
        return "icons/function/" + name
    if group.startswith("battlebg-"):
        return f"bg/battle/{group.split('-', 1)[1]}/{name}"
    if group.startswith(("fx-", "hero-")):
        return spine_logical(path, group, "webp")
    raise SystemExit(f"no naming rule for group {group!r}; add one to logical_image() first")


def logical_atlas(plist_path):  # resource/common/common.plist -> ui/common/common.json
    return "ui/" + plist_path.split("/", 1)[1].rsplit(".", 1)[0] + ".json"


def ints(s):
    return [int(x) for x in re.findall(r"-?\d+", s)]


def atlas_json(pl, texture_logical, size):
    frames = {}
    for name, f in pl["frames"].items():
        x, y, w, h = ints(f["frame"])
        ox, oy = ints(f.get("offset", "{0,0}"))
        sw, sh = ints(f["sourceSize"])
        frames[name] = {"x": x, "y": y, "w": w, "h": h, "rotated": bool(f.get("rotated")), "ox": ox, "oy": oy, "sw": sw, "sh": sh}
    return {"texture": texture_logical, "size": size, "frames": frames}


def recovered_catalog(source):
    found, audit = {}, {}
    formats = {"png": "png", "webp": "webp", "jpeg": "jpg"}
    with (source.recovered / "resources/restored-paths.csv").open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            digest, path = row["hash"], row["lookup_path"]
            if row["layer"] != "game" or not path or not source.file(path).is_file():
                continue
            found[digest] = path
            if row["format"] in formats and row["width"] and row["height"]:
                audit[digest] = {"fmt": formats[row["format"]], "w": int(row["width"]), "h": int(row["height"])}
    return found, audit


def main(assets, version, groups, out_dir=None, original_root=None):
    original = Path(original_root or f"{assets}/source/restored-source")
    recovered = recovered_root(original)
    archive = None
    if recovered is not None:
        source = OriginalAssets(original)
        found, audit = recovered_catalog(source)
        lua_root = source.lua

        def original_file(digest, path):
            return source.file(path)

        def read_image(digest):
            return source.file(found[digest]).read_bytes()
    else:
        legacy = original / "outputs"
        if original_root is not None and not (legacy / "recovery-tools").is_dir():
            raise FileNotFoundError("Supply base_decompiled, its parent, or a legacy recovery root: " + str(original))
        rep = Path(assets) / "reports"
        audit = {row["name"].rsplit(".", 1)[0]: row for row in json.loads((rep / "audit.json").read_text())["images"]}
        found = json.loads((rep / "resmap.json").read_text())["found"]
        lua_root = legacy / "readable-source/lua" / TABLES
        pkg = legacy / "apk-extracted/assets/HASH"
        archive = zipfile.ZipFile(Path(assets) / "source/decrypted-images.zip")

        def original_file(digest, path):
            return pkg / digest[0] / (digest + Path(path).suffix)

        def read_image(digest):
            return archive.read("decoded/" + audit[digest]["name"])

    lua = os.fspath(lua_root)
    if "battle" in groups or "battle-buffs" in groups:
        from battle_models_table import table as battle_models
        from buffs_table import table as buffs
        from skill_fx_res_table import entities
        from hero_skills_table import skill_rows
        buff_rows, auras, effects = buffs(lua), battle_models(lua, "auras"), entities(lua)
        auras["passives"] = {bid: row[1] for bid, row in skill_rows(lua).items()
                             if row[8] == "passive_skill" and row[22] == 1}
        effect_ids = {row[i] for row in buff_rows.values() for i in (5, 7)} | set(auras["fx"].values())
        models = {name for kind in ("p", "u", "s") for name in auras[kind].values()}
        models.update(name for id_ in effect_ids for name in effects.get(str(id_), [])[:2] if name)
        groups = set(groups) | {"fx-" + name for name in models}
    if "skillicon" in groups:
        from hero_skill_info_table import table as hero_skill_info
        skill_info = hero_skill_info(lua)
    if recovered is None:
        sys.path.insert(0, str(legacy / "recovery-tools"))
        from resource_hash import resource_hash

        if "mainui" in groups:
            # PlayerHead and CommonNum use these dynamically outside the mainui CSB.
            found.update((resource_hash(path), path) for path in MAINUI_AVATAR_RESOURCES)
        if "skillicon" in groups:
            icons = {skill_info["k"][str(sid)][2] for skills in skill_info["h"].values() for sid in skills[1:]}
            for icon in icons:
                path = f"resource/skillicon/{icon}.png"
                digest = resource_hash(path)
                if digest in audit:
                    found[digest] = path
        for group in groups:
            if group.startswith("battlebg-"):
                for name in ("b_bg.jpg", "map_bg.png", "m_bg.jpg"):
                    path = f"resource/bigbg/battle_bg/{group.split('-', 1)[1]}/{name}"
                    digest = resource_hash(path)
                    if digest in audit:
                        found[digest] = path
            elif group.startswith(("fx-", "hero-")):
                model = group.split("-", 1)[1]
                for name in SPINE_ACTIONS:
                    for ext in ("skel", "json", "atlas"):
                        path = f"{SPINE_BASE}/{model}/{name}.{ext}"
                        digest = resource_hash(path)
                        if digest not in found and original_file(digest, path).is_file():
                            found[digest] = path
                    path = f"{SPINE_BASE}/{model}/{name}.atlas"
                    digest = resource_hash(path)
                    if digest not in found:
                        continue
                    for line in original_file(digest, path).read_text(encoding="utf-8", errors="replace").splitlines():
                        if line.strip().lower().endswith(".png"):
                            page = f"{SPINE_BASE}/{model}/{line.strip()}"
                            image_hash = resource_hash(page)
                            if image_hash in audit:
                                found.setdefault(image_hash, page)

    inv = {path: digest for digest, path in found.items()}
    out = os.fspath(out_dir) if out_dir is not None else f"{assets}/build/{version}"
    os.makedirs(f"{out}/f", exist_ok=True)
    files, tmp = {}, tempfile.mkdtemp()
    unconverted = []
    spine_pages = set()
    omitted_atlas_rects = {}

    def put(logical, data, ext, group, src, **extra):
        digest = hashlib.sha256(data).hexdigest()[:20]
        os.makedirs(f"{out}/f/{digest[:2]}", exist_ok=True)
        open(f"{out}/f/{digest[:2]}/{digest}.{ext}", "wb").write(data)
        files[logical] = {"hash": digest, "ext": ext, "bytes": len(data), "group": group, "src": src, **extra}

    resources = sorted(found.items(), key=lambda kv: kv[1])
    # A Spine action is usable only when its skeleton, atlas and every texture page are available.
    # Resolve complete actions before encoding textures so pages shared with a usable action are kept.
    for h, p in resources:
        g = group_of(p)
        if g not in groups or not g.startswith(("fx-", "hero-")) or not p.endswith(".atlas"):
            continue
        base = p.removesuffix(".atlas")
        # Keep existing binary exports authoritative when present; a few real
        # actions (h_lvniu/action1, E77002/action) shipped only as Spine JSON.
        candidates = [base + ext for ext in (".skel", ".json") if inv.get(base + ext)]
        if not candidates:
            continue
        atlas = original_file(h, p).read_bytes()
        directory = p.rsplit("/", 1)[0]
        pages = {f"{directory}/{line.strip()}" for line in atlas.decode("utf-8", errors="replace").splitlines()
                 if line.strip().lower().endswith(".png")}
        if not pages or any(inv.get(page) not in audit for page in pages):
            continue
        converted = None
        for source in candidates:
            source_hash = inv[source]
            source_ext = source.rsplit(".", 1)[1]
            try:
                data = original_file(source_hash, source).read_bytes()
                # Binary conversion verifies that every byte was consumed.
                converted = convert(data) if source_ext == "skel" else convert_json(data)
                break
            except Exception as e:
                unconverted.append(f"{source}: {type(e).__name__} {e}")
        if converted is None:
            continue
        skeleton = json.dumps(converted, separators=(",", ":")).encode()
        put(spine_logical(source, g, "json"), skeleton, "json", g, source,
            sourceFormat=source_ext, sourceSpine=converted["skeleton"]["spine"],
            sourceBytes=len(data), sourceSha256=hashlib.sha256(data).hexdigest())
        put(spine_logical(p, g, "atlas"), atlas, "atlas", g, p)
        spine_pages.update(pages)

    for h, p in resources:
        g = group_of(p)
        if g not in groups:
            continue
        if g.startswith(("fx-", "hero-")) and p not in spine_pages:
            continue
        if p.endswith(".plist"):  # atlas table
            pl = plistlib.loads(original_file(h, p).read_bytes())
            tex = p.rsplit("/", 1)[0] + "/" + pl["metadata"]["textureFileName"]
            page = audit[inv[tex]]
            if p == HERO_ATLAS:
                card = pl["frames"].pop(EMPTY_FORMATION_CARD, None)
                if card:
                    omitted_atlas_rects[tex] = ints(card["frame"])
            put(logical_atlas(p), json.dumps(atlas_json(pl, logical_image(tex, g), [page["w"], page["h"]]), separators=(",", ":")).encode(), "json", g, p)
            continue
        if h not in audit:
            continue
        r = audit[h]
        data = read_image(h)
        if r["fmt"] == "png" or p in omitted_atlas_rects:
            src = f"{tmp}/{h}.{r['fmt']}"
            open(src, "wb").write(data)
            if p in omitted_atlas_rects:
                # The plist sorts before its page. Erase the pixels and their one-pixel extrusion as well as the frame entry.
                x, y, w, h_card = omitted_atlas_rects[p]
                trimmed = f"{tmp}/{h}-trimmed.png"
                box = f"format=rgba,drawbox=x={x - 1}:y={y - 1}:w={w + 2}:h={h_card + 2}:color=black@0:t=fill:replace=1"
                subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", src, "-vf", box,
                                "-frames:v", "1", "-update", "1", trimmed], check=True)
                src = trimmed
            subprocess.run(["cwebp", "-quiet", "-q", "85", "-m", "6", "-alpha_q", "100", "-exact", src, "-o", f"{tmp}/{h}.webp"], check=True)
            data, ext = open(f"{tmp}/{h}.webp", "rb").read(), "webp"
        else:
            ext = r["fmt"]
        put(logical_image(p, g), data, ext, g, p, w=r["w"], h=r["h"])

    for g in groups:
        for csb in LAYOUTS.get(g, []):
            cp = next((p for p in found.values() if p.endswith("/" + csb)), None)
            if not cp:
                raise SystemExit(f"layout {csb} not found")
            h = inv[cp]
            t = tree(original_file(h, cp))

            def rewrite(n):
                if csb == "hero/form_go_fight_panel.csb":
                    # The recovered layout still contains hidden legacy cards. Keep them out of the release layout too.
                    n["children"] = [child for child in n["children"] if not any(
                        r["plist"] == HERO_ATLAS and r["path"] == EMPTY_FORMATION_CARD for r in child["res"]
                    )]
                for r in n["res"]:
                    # a frame inside an atlas is addressed as <logical atlas json>#<frame name>; a loose image by its original path
                    r["atlas"] = logical_atlas(r["plist"]) if r["plist"] else ""
                    # a loose image (an item icon) is addressed by its own logical path
                    r["image"] = "" if r["plist"] or not group_of(r["path"]) else logical_image(r["path"], group_of(r["path"]))
                for c in n["children"]:
                    rewrite(c)
            rewrite(t)
            put("layouts/" + csb.rsplit(".", 1)[0] + ".json", json.dumps(t, ensure_ascii=False, separators=(",", ":")).encode(), "json", g, cp)

    if "centerscene" in groups:  # the atlas of the building plates; its plist has no name in resmap, the hash is of resource/centerscene/centerscene.plist
        city_atlas = "resource/centerscene/centerscene.plist"
        pl = plistlib.loads(original_file(inv.get(city_atlas, "14DB545CBFF36DD3"), city_atlas).read_bytes())
        assert pl["metadata"]["textureFileName"] == "centerscene.png"
        put("ui/centerscene/centerscene.json", json.dumps(atlas_json(pl, "bg/centerscene.webp", [256, 512]), separators=(",", ":")).encode(), "json", "centerscene", city_atlas)
        cities = lua_table(lua_root / "main_scene_data.lua", "Config.city_data")
        main_city = next(row for row in cities if row["id"] == 1)
        buildings = [entry for entry in main_city["building_list"] if entry["bid"] in H5_CITY_BUILDINGS]
        assert {entry["bid"] for entry in buildings} == H5_CITY_BUILDINGS
        city = {"width": main_city["width"], "height": main_city["height"], "buildings": buildings}
        put("tables/city.json", json.dumps(city, ensure_ascii=False, separators=(",", ":")).encode(), "json", "centerscene", "main_scene_data.lua")

    if "scene" in groups:  # the main-city scene layers named by scene_names.py (day and night are the same pictures in the package: time 1 only)
        for n in ("1", "2", "3", "4"):
            src = next(f for f in os.listdir(f"{assets}/scene/centercity/1") if f.startswith(n + "."))
            put(f"scene/centercity/{n}.webp", open(f"{assets}/scene/centercity/1/{src}", "rb").read(), "webp", "scene", f"resource/centerscene/centercity/1/{src}")

    if "icons-item" in groups:  # the item table the icons are looked up with (name, icon number, type, quality)
        from items_table import table
        put("tables/items.json", json.dumps(table(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-item", "item_data*.lua")

    if "icons-head" in groups:  # bid and star -> head picture, name, camp
        from partners_table import table as partners
        put("tables/partners.json", json.dumps(partners(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-head", "partner_data.lua")

    if "hero" in groups:  # what a level costs, the level caps, the career and the position text: the train panel of the hero info window
        from hero_growth_table import table as hero_growth
        put("tables/hero_growth.json", json.dumps(hero_growth(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "hero", "partner_data.lua")

    if "skillicon" in groups:
        put("tables/hero_skill_info.json", json.dumps(skill_info, ensure_ascii=False, separators=(",", ":")).encode(), "json", "skillicon", "skill_data*.lua")

    if "icons-function" in groups:  # the level-opened function icons: id -> icon picture, row, order, name, level
        from functions_table import table as functions
        put("tables/functions.json", json.dumps(functions(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-function", "function_data.lua")

    if "battledrama" in groups:  # the main-line stage table: id -> name, unit, shown rewards, per-minute rewards, level limit, next stage
        from dungeons_table import table as dungeons
        put("tables/dungeons.json", json.dumps(dungeons(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "battledrama", "dungeon_data.lua")
        from role_exp_table import table as role_exp  # the exp bar of the hook and quick battle reward window
        put("tables/role_exp.json", json.dumps(role_exp(lua), separators=(",", ":")).encode(), "json", "battledrama", "role_data.lua")

    if "battle" in groups:  # which Spine model a hero (bid_star) or a main-line monster (unit id) is drawn with
        from battle_models_table import table as battle_models
        put("tables/battle_models.json", json.dumps(battle_models(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "battle",
            "partner_data.lua, unit_data*.lua, element_temple_data.lua")
        from skill_actions_table import table as skill_actions  # the attack animation of each skill (anime_user_atk of its effect group)
        put("tables/skill_actions.json", json.dumps(skill_actions(lua), separators=(",", ":")).encode(), "json", "battle", "skill_data*.lua")
        from skill_fx_table import table as skill_fx  # how a skill is played: effect rows, shake table, each model's run to the target and back
        put("tables/skill_fx.json", json.dumps(skill_fx(lua), separators=(",", ":")).encode(), "json", "battle", "skill_data*.lua, battle_act_data.lua")
        from hero_skills_table import table as hero_skills  # the skills of each hero: only the demo page (?skilldemo=) reads it
        put("tables/hero_skills.json", json.dumps(hero_skills(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "battle", "partner_data.lua, skill_data*.lua")
        from skill_fx_res_table import table as skill_fx_res  # which effect models a skill's effect row plays, and where (the entities of skill_data.lua)
        put("tables/skill_fx_res.json", json.dumps(skill_fx_res(lua), separators=(",", ":")).encode(), "json", "battle", "skill_data*.lua")
        tune_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "skill_tune.json")  # the hand corrections made with ?skilltune= (mini/serve.py saves it here)
        tune = open(tune_path, "rb").read() if os.path.exists(tune_path) else b'{"anim":{},"move":{},"fx":{}}'
        put("tables/skill_tune.json", json.dumps(json.loads(tune), separators=(",", ":"), sort_keys=True).encode(), "json", "battle", "skill_tune.json")

    if "battle" in groups or "battle-buffs" in groups:
        put("tables/battle_auras.json", json.dumps(auras, separators=(",", ":")).encode(), "json", "battle", "partner_data.lua, unit_data*.lua, partner_skin_data.lua")
        put("tables/buffs.json", json.dumps(buff_rows, ensure_ascii=False, separators=(",", ":")).encode(), "json", "battle", "skill_data.lua")
        for icon in sorted({row[2] for row in buff_rows.values()} - {0}):
            path = f"resource/bufficon/{icon}.png"  # PathTool.getBuffRes
            digest = inv.get(path) if recovered is not None else resource_hash(path)
            image = audit.get(digest)
            if image is None:
                unconverted.append(path)
                continue
            put(f"ui/bufficon/{icon}.webp", read_image(digest), image["fmt"], "battle", path,
                w=image["w"], h=image["h"])

    if archive is not None:
        archive.close()
    manifest = {"version": version, "platform": "web", "files": files}
    json.dump(manifest, open(f"{out}/manifest.web.json", "w"), ensure_ascii=False, indent=1)
    for u in unconverted:
        print(f"NOT CONVERTED {u}")
    print(f"{version}: {len(files)} files, {sum(f['bytes'] for f in files.values()) / 1e6:.2f} MB -> {out}")
    for k, f in files.items():
        print(f"  {k:34s} {f['ext']:5s} {f['bytes']:>8} B  {f['hash']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assets")
    parser.add_argument("version")
    parser.add_argument("groups", nargs="+")
    parser.add_argument("--original", help="recovered APK output folder (or its parent)")
    parser.add_argument("--out", help="write the release to this directory")
    args = parser.parse_args()
    main(args.assets, args.version, args.groups, args.out, args.original)

#!/usr/bin/env python3
"""Build a release: images, atlas tables and layouts of the chosen groups, every output named by its content hash, plus the manifest.

  python3 pipeline/build_release.py <assets-dir> <version> <group> [group ...]

Reads <assets-dir>/source/{decrypted-images.zip,restored-source} and <assets-dir>/reports/{audit,resmap}.json (see docs/PATHS.md).
Writes <assets-dir>/build/<version>/f/<hash[:2]>/<hash>.<ext> and <assets-dir>/build/<version>/manifest.web.json.

Three kinds of file, all listed in the manifest under a logical path:
  images   resource/... -> boot/<name>.webp, ui/<dir>/<name>.webp. A png is re-encoded as lossy webp (q85, alpha lossless, see
           docs/reports/GIANTS.md and TEXTURES.md). Existing webp and jpg are copied except for atlases with excluded frames.
  atlases  resource/<dir>/<name>.plist -> ui/<dir>/<name>.json: {texture, size, frames{name: x,y,w,h,rotated,ox,oy,sw,sh}}.
  layouts  a .csb -> layouts/<dir>/<name>.json: the node tree (csb_tree.py), resource references rewritten to logical atlas paths.
Building the hero group uses ffmpeg to clear the obsolete formation card from the shared atlas before WebP encoding.
A group with no naming rule stops the build instead of inventing names.
"""
import hashlib
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from audit import webp_info  # noqa: E402
from csb_tree import tree  # noqa: E402
from skel_to_json import convert, convert_json  # noqa: E402

LAYOUTS = {"boot": ["login/user_panel.csb"], "mainui": ["mainui/mainui_view.csb"],
           "tips": ["tips/skill_tips.csb"],
           "backpack": ["backpack/backpack_window.csb", "backpack/goods_item.csb"],
           "hero": ["hero/hero_bag_window.csb", "hero/hero_main_info_window.csb", "hero/hero_main_tab_train_panel.csb", "hero/hero_main_tab_equip_panel.csb", "hero/hero_tips_attr_panel.csb"], "herolibrary": ["hero/hero_library_main_window.csb", "hero/hero_library_main_item.csb", "hero/hero_library_info_window.csb"], "form": ["hero/form_go_fight_panel.csb"], "battle": ["battle/battle_mvp_view.csb", "battle/battle_fail_view.csb"], "battledrama": ["battle/battle_button_list.csb", "battle/battle_resources_collect.csb", "battledrama/battle_drama_quick_battle_windows.csb", "battledrama/battle_drama_hook_reward_windows.csb"]}  # group -> csb paths (under the recovered csb directory) shipped as layouts


HERO_ATLAS = "resource/hero/hero.plist"
EMPTY_FORMATION_CARD = "hero_info_21.png"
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


def main(assets, version, groups, out_dir=None):
    rep = f"{assets}/reports"
    audit = {r["name"].rsplit(".", 1)[0]: r for r in json.load(open(f"{rep}/audit.json"))["images"]}
    found = json.load(open(f"{rep}/resmap.json"))["found"]
    if "battle" in groups or "battle-buffs" in groups:
        from battle_models_table import table as battle_models
        from buffs_table import table as buffs
        from skill_fx_res_table import entities
        from hero_skills_table import skill_rows
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        buff_rows, auras, effects = buffs(lua), battle_models(lua, "auras"), entities(lua)
        auras["passives"] = {bid: row[1] for bid, row in skill_rows(lua).items()
                             if row[8] == "passive_skill" and row[22] == 1}
        effect_ids = {row[i] for row in buff_rows.values() for i in (5, 7)} | set(auras["fx"].values())
        models = {name for kind in ("p", "u", "s") for name in auras[kind].values()}
        models.update(name for id_ in effect_ids for name in effects.get(str(id_), [])[:2] if name)
        groups = set(groups) | {"fx-" + name for name in models}
    if "mainui" in groups:
        sys.path.insert(0, f"{assets}/source/restored-source/outputs/recovery-tools")
        from resource_hash import resource_hash
        # PlayerHead and CommonNum select these assets at runtime, outside the mainui CSB.
        found.update((resource_hash(path), path) for path in MAINUI_AVATAR_RESOURCES)
    if "skillicon" in groups:
        from hero_skill_info_table import table as hero_skill_info
        sys.path.insert(0, f"{assets}/source/restored-source/outputs/recovery-tools")
        from resource_hash import resource_hash
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        skill_info = hero_skill_info(lua)
        # PathTool.getSkillRes builds these names from the skill table. The first hero slot is the hidden normal attack.
        visible_icons = {skill_info["k"][str(sid)][2] for slots in skill_info["h"].values() for sid in slots[1:]}
        for icon in visible_icons:
            path = f"resource/skillicon/{icon}.png"
            digest = resource_hash(path)
            if digest in audit:
                found[digest] = path
    for g in groups:  # a battle background's layers have no entry in resmap (their names are built by the Lua), so look them up by hash
        if g.startswith("battlebg-"):
            sys.path.insert(0, f"{assets}/source/restored-source/outputs/recovery-tools")
            from resource_hash import resource_hash
            for name in ("b_bg.jpg", "map_bg.png", "m_bg.jpg"):
                p = f"resource/bigbg/battle_bg/{g.split('-', 1)[1]}/{name}"
                if resource_hash(p) in audit:
                    found[resource_hash(p)] = p
    pkg = f"{assets}/source/restored-source/outputs/apk-extracted/assets/HASH"
    for g in groups:  # a Spine model with no entry in resmap (the h_xxx heroes, a second atlas page): find its files by hashing the names
        if g.startswith(("fx-", "hero-")):
            sys.path.insert(0, f"{assets}/source/restored-source/outputs/recovery-tools")
            from resource_hash import resource_hash
            model = g.split("-", 1)[1]
            for name in SPINE_ACTIONS:
                for ext in ("skel", "json", "atlas"):
                    path = f"{SPINE_BASE}/{model}/{name}.{ext}"
                    h = resource_hash(path)
                    if h not in found and os.path.exists(f"{pkg}/{h[0]}/{h}.{ext}"):
                        found[h] = path
                atlas = resource_hash(f"{SPINE_BASE}/{model}/{name}.atlas")
                for line in (open(f"{pkg}/{atlas[0]}/{atlas}.atlas", encoding="utf-8", errors="replace").read().splitlines() if atlas in found else []):
                    if line.strip().lower().endswith(".png"):
                        path = f"{SPINE_BASE}/{model}/{line.strip()}"
                        h = resource_hash(path)
                        if h not in found and h in audit:
                            found[h] = path
    inv = {p: h for h, p in found.items()}
    z = zipfile.ZipFile(f"{assets}/source/decrypted-images.zip")
    pkg = f"{assets}/source/restored-source/outputs/apk-extracted/assets/HASH"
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

    for group in groups:
        if group.startswith("battlebg-"):
            map_id = group.split("-", 1)[1]
            source = f"scene/battle/{map_id}/campaign_ground.webp"
            if os.path.isfile(f"{assets}/{source}"):
                with open(f"{assets}/{source}", "rb") as artwork:
                    data = artwork.read()
                _, width, height, _ = webp_info(data)
                put(f"bg/battle/{map_id}/campaign_ground.webp", data, "webp", group, source, w=width, h=height)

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
        atlas = open(f"{pkg}/{h[0]}/{h}.atlas", "rb").read()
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
                data = open(f"{pkg}/{source_hash[0]}/{source_hash}.{source_ext}", "rb").read()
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
            pl = plistlib.load(open(f"{pkg}/{h[0]}/{h}.plist", "rb"))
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
        data = z.read("decoded/" + r["name"])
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
            t = tree(f"{pkg}/{h[0]}/{h}.csb")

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
        pl = plistlib.load(open(f"{pkg}/1/14DB545CBFF36DD3.plist", "rb"))
        assert pl["metadata"]["textureFileName"] == "centerscene.png"
        put("ui/centerscene/centerscene.json", json.dumps(atlas_json(pl, "bg/centerscene.webp", [256, 512]), separators=(",", ":")).encode(), "json", "centerscene", "resource/centerscene/centerscene.plist")
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW/main_scene_data.lua"
        src = open(lua, encoding="utf-8").read()
        block = src[src.index("id = 1,") - 120:src.index("id = 2,")]  # Config.city_data[1], the main city (the next city's id comes before its own building list)
        b = re.compile(r'bid = (\d+),\n\t+dir = (\d+),\n\t+dun_id = (\d+),\n\t+layer = (\d+),\n\t+name = "([^"]*)",\n\t+name_x = (-?\d+),\n\t+name_y = (-?\d+),\n\t+res = "([^"]*)",\n\t+type = (\d+),\n\t+x = (\d+),\n\t+y = (\d+)')
        city = {"width": 1350, "height": 1280, "buildings": [dict(zip(("bid", "dir", "dun_id", "layer", "name", "name_x", "name_y", "res", "type", "x", "y"), [int(v) if v.lstrip("-").isdigit() else v for v in m.groups()])) for m in b.finditer(block)]}
        assert len(city["buildings"]) == 7, len(city["buildings"])
        put("tables/city.json", json.dumps(city, ensure_ascii=False, separators=(",", ":")).encode(), "json", "centerscene", "main_scene_data.lua")

    if "scene" in groups:  # the main-city scene layers named by scene_names.py (day and night are the same pictures in the package: time 1 only)
        for n in ("1", "2", "3", "4"):
            src = next(f for f in os.listdir(f"{assets}/scene/centercity/1") if f.startswith(n + "."))
            put(f"scene/centercity/{n}.webp", open(f"{assets}/scene/centercity/1/{src}", "rb").read(), "webp", "scene", f"resource/centerscene/centercity/1/{src}")

    if "icons-item" in groups:  # the item table the icons are looked up with (name, icon number, type, quality)
        from items_table import table
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/items.json", json.dumps(table(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-item", "item_data*.lua")

    if "icons-head" in groups:  # bid and star -> head picture, name, camp
        from partners_table import table as partners
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/partners.json", json.dumps(partners(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-head", "partner_data.lua")

    if "hero" in groups:  # what a level costs, the level caps, the career and the position text: the train panel of the hero info window
        from hero_growth_table import table as hero_growth
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/hero_growth.json", json.dumps(hero_growth(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "hero", "partner_data.lua")

    if "skillicon" in groups:
        put("tables/hero_skill_info.json", json.dumps(skill_info, ensure_ascii=False, separators=(",", ":")).encode(), "json", "skillicon", "skill_data*.lua")

    if "icons-function" in groups:  # the level-opened function icons: id -> icon picture, row, order, name, level
        from functions_table import table as functions
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/functions.json", json.dumps(functions(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "icons-function", "function_data.lua")

    if "battledrama" in groups:  # the main-line stage table: id -> name, unit, shown rewards, per-minute rewards, level limit, next stage
        from dungeons_table import table as dungeons
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/dungeons.json", json.dumps(dungeons(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "battledrama", "dungeon_data.lua")
        from role_exp_table import table as role_exp  # the exp bar of the hook and quick battle reward window
        put("tables/role_exp.json", json.dumps(role_exp(lua), separators=(",", ":")).encode(), "json", "battledrama", "role_data.lua")

    if "battle" in groups:  # which Spine model a hero (bid_star) or a main-line monster (unit id) is drawn with
        from battle_models_table import table as battle_models
        lua = f"{assets}/source/restored-source/outputs/readable-source/lua/ePoCrKQkWA3vpiOwu2oNfOh02MOeNheW"
        put("tables/battle_models.json", json.dumps(battle_models(lua), ensure_ascii=False, separators=(",", ":")).encode(), "json", "battle", "partner_data.lua, unit_data*.lua")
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
        sys.path.insert(0, f"{assets}/source/restored-source/outputs/recovery-tools")
        from resource_hash import resource_hash
        put("tables/battle_auras.json", json.dumps(auras, separators=(",", ":")).encode(), "json", "battle", "partner_data.lua, unit_data*.lua, partner_skin_data.lua")
        put("tables/buffs.json", json.dumps(buff_rows, ensure_ascii=False, separators=(",", ":")).encode(), "json", "battle", "skill_data.lua")
        for icon in sorted({row[2] for row in buff_rows.values()} - {0}):
            path = f"resource/bufficon/{icon}.png"  # PathTool.getBuffRes
            image = audit.get(resource_hash(path))
            if image is None:
                unconverted.append(path)
                continue
            put(f"ui/bufficon/{icon}.webp", z.read("decoded/" + image["name"]), image["fmt"], "battle", path,
                w=image["w"], h=image["h"])

    manifest = {"version": version, "platform": "web", "files": files}
    json.dump(manifest, open(f"{out}/manifest.web.json", "w"), ensure_ascii=False, indent=1)
    for u in unconverted:
        print(f"NOT CONVERTED {u}")
    print(f"{version}: {len(files)} files, {sum(f['bytes'] for f in files.values()) / 1e6:.2f} MB -> {out}")
    for k, f in files.items():
        print(f"  {k:34s} {f['ext']:5s} {f['bytes']:>8} B  {f['hash']}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])

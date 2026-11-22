#!/usr/bin/env python3
"""Build the group 300 summon screen and result overlay from restored client resources.

Usage: build_summon_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT SERVER_SUMMON_JSON
"""
import json
import sys
from functools import partial
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import Literal, table


def summon_inputs(lua, policy_path):
    recruit = lua / "recruit_data.lua"
    partner = lua / "partner_data.lua"
    groups = table(recruit, "Config.RecruitData.data_partnersummon_data")
    group = groups["300"]
    # The radial progress meter reads the price of one score summon even on the advanced panel.
    score_goal = groups["400"]["exchange_once"][0][1]
    # RegisterSummon normalizes the weights and converts low-star picks into items.
    weights = dict(json.loads(policy_path.read_text())["groups"]["300"]["pool"])
    total = sum(weights.values())
    original = table(recruit, "Config.RecruitData.data_summon_data")["300"].values()
    by_item = {row["item_id"]: row for row in table(partner, "Config.PartnerData.data_partner_base").values()}
    stars = table(partner, "Config.PartnerData.data_partner_star_table")
    library = table(partner, "Config.PartnerData.data_partner_library_table")
    scales = table(lua / "battle_act_data.lua", "Config.BattleActData.data_get_model_show_scale")
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    action_ids = (110, 120, 156, 1313, 1314, 1315, 1316, 1317)
    models = [(effects[str(effect_id)], "action") for effect_id in action_ids]
    models.append(("E24756", "action"))  # NewPartnerSummonWindow.showArenaPeakEffect
    heroes, preview = {}, []
    hero_chance = 0
    for entry in original:
        hero = by_item[entry["base_id"]]
        bid, star = hero["bid"], hero["init_star"]
        if bid not in weights or star < 5:
            continue
        chance = 100 * weights[bid] / total
        hero_chance += chance
        preview.append({**entry, "tier": "五星", "summon_desc": str(chance)})
        star_data = Literal(stars[f"{bid}_{star}"]).value()
        model = star_data[2]
        heroes[bid] = {key: hero[key] for key in ("show_effect", "hero_pos", "voice", "draw_res")}
        heroes[bid].update(model=model, scale=scales.get(model, 1000) / 1000,
                           voice_str=Literal(library[str(bid)]).value()[2])
        if hero["show_effect"] == 1 and hero["draw_res"]:
            models.append((model, "show"))
            if star_data[18]:
                models.append((star_data[18], "action"))
    bases = {hero["bid"]: hero for hero in by_item.values()}
    assert set(heroes) == {bid for bid in weights if bases[bid]["init_star"] >= 5}
    rules = [
        {"id": 1, "title": "高级召唤规则", "desc": "每次召唤获得五星英雄或英雄碎片。"},
        {"id": 4, "title": "基础概率", "desc": f"五星英雄    {hero_chance:.4f}%\n英雄碎片    {100 - hero_chance:.4f}%"},
    ]
    layouts = [
        "newpartnersummon/newpartnersummon_window.csb",
        "partnersummon/partnersummon_hero_info.csb",
        "common/common_explain_view.csb",
        "common/common_alert.csb",
        "seerpalace/seerpalace_preview_window.csb",
    ]
    resources = [
        "resource/newpartnersummon/newpartnersummon.plist",
        "resource/partnersummon/partnersummon.plist",
        "resource/num/type31.plist",
        "resource/newpartnersummon/newpartnersummon_bg2.jpg",
        "resource/newpartnersummon/partnersummon_role2.png",
        "resource/bigbg/bigbg_12.png",
        "resource/bigbg/txt_cn_bigbg_18.png",
        "resource/bigbg/partnersummon/partnersummon_call_bg_300.jpg",
        # The hero detail reveal uses the same background for every summon group.
        "resource/bigbg/partnersummon/partnersummon_call_bg_400.jpg",
    ]
    items = item_table(lua)
    item_ids = {entry["base_id"] for entry in preview}
    for key in ("item_once", "ext_item_once", "exchange_once", "exchange_once_gain", "recruit_hero_gain"):
        item_ids.update(item_id for item_id, _ in group[key])
    resources.extend(f"resource/item/{items[str(item_id)][1]}.png" for item_id in sorted(item_ids))
    config = {"group": group, "scoreGoal": score_goal, "rules": rules, "preview": preview, "heroes": heroes}
    return layouts, resources, models, {"tables/summon_ui.json": config}


if __name__ == "__main__":
    inputs = partial(summon_inputs, policy_path=Path(sys.argv[4]).resolve())
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="summon-ui", layout_styles=True)

#!/usr/bin/env python3
"""Build the group 300 summon screen and result overlay from restored client resources.

Usage: build_summon_ui.py ORIGINAL_ROOT BASE_RELEASE NEW_FRAGMENT_DIRECTORY [H5_POOL_JSON]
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


DEFAULT_POOL = Path(__file__).resolve().parents[2] / "2DRoundServer/internal/game/data/h5_advanced_summon.json"


def summon_inputs(lua, policy_path=DEFAULT_POOL):
    recruit = lua / "recruit_data.lua"
    partner = lua / "partner_data.lua"
    groups = table(recruit, "Config.RecruitData.data_partnersummon_data")
    group = groups["300"]
    # The radial progress meter reads the price of one score summon even on the advanced panel.
    score_goal = groups["400"]["exchange_once"][0][1]
    policy = json.loads(policy_path.read_text())
    tiers = policy["tiers"]
    total = sum(t["weight"] * len(t["heroes"]) for t in tiers)
    by_hero = {bid: t for t in tiers for bid in t["heroes"]}
    assert len(by_hero) == sum(len(t["heroes"]) for t in tiers)
    guaranteed, = [tier for tier in tiers if tier.get("guaranteed")]
    pity = policy["pity"]
    guarantee_name = guaranteed["name"]
    rules = [
        {"id": 1, "title": "高级召唤规则",
         "desc": f"每抽获得一名非传奇五星英雄。连续 {pity - 1} 抽未获得{guarantee_name}英雄，第 {pity} 抽必出{guarantee_name}。"
                 f"保底从 {len(guaranteed['heroes'])} 名{guarantee_name}英雄中等概率抽取，提前抽中任意{guarantee_name}英雄会重新计数。"
                 "免费、召唤券和钻石共用进度，十连逐抽结算，进度跨日保留。"},
        {"id": 4, "title": "基础概率",
         "desc": "\n".join(f"{t['name']}五星    {100 * t['weight'] * len(t['heroes']) / total:g}%" for t in tiers)},
    ]
    original = table(recruit, "Config.RecruitData.data_summon_data")["300"].values()
    by_item = {row["item_id"]: row for row in table(partner, "Config.PartnerData.data_partner_base").values()}
    stars = table(partner, "Config.PartnerData.data_partner_star_table")
    library = table(partner, "Config.PartnerData.data_partner_library_table")
    scales = table(lua / "battle_act_data.lua", "Config.BattleActData.data_get_model_show_scale")
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    action_ids = (110, 120, 156, 1313, 1314, 1315, 1316, 1317)
    models = [(effects[str(effect_id)], "action") for effect_id in action_ids]
    models.append(("E24756", "action"))  # NewPartnerSummonWindow.showArenaPeakEffect
    heroes, pool, preview = {}, [], []
    for entry in original:
        hero = by_item[entry["base_id"]]
        bid, star = hero["bid"], hero["init_star"]
        if bid not in by_hero:
            continue
        assert star == 5 and hero["camp_type"] in (1, 2, 3, 4, 5), bid
        tier = by_hero[bid]
        chance = 100 * tier["weight"] / total
        preview.append({**entry, "tier": tier["name"], "summon_desc": str(chance)})
        star_data = Literal(stars[f"{bid}_{star}"]).value()
        model = star_data[2]
        heroes[bid] = {key: hero[key] for key in ("show_effect", "hero_pos", "voice", "draw_res")}
        heroes[bid].update(model=model, scale=scales.get(model, 1000) / 1000,
                           voice_str=Literal(library[str(bid)]).value()[2])
        pool.append([bid, chance])
        if hero["show_effect"] == 1 and hero["draw_res"]:
            models.append((model, "show"))
            if star_data[18]:
                models.append((star_data[18], "action"))
    assert set(heroes) == set(by_hero)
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
    config = {"group": group, "scoreGoal": score_goal, "rules": rules, "starRates": {"5": 100}, "pity": pity,
              "preview": preview, "pool": pool, "heroes": heroes}
    return layouts, resources, models, {"tables/summon_ui.json": config}


if __name__ == "__main__":
    inputs = partial(summon_inputs, policy_path=Path(sys.argv[4]).resolve()) if len(sys.argv) > 4 else summon_inputs
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="summon-ui")

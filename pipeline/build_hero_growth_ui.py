#!/usr/bin/env python3
"""Export original hero growth presentation data and assets as an H5 release overlay.

Usage: build_hero_growth_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from hero_skills_table import skill_rows, star_rows
from items_table import table as item_table
from lua_ui_data import table
from partners_table import table as partners


def inputs(lua):
    layouts = [
        "hero/hero_main_tab_upgrade_star_panel.csb", "hero/hero_upgrade_star_select_panel.csb",
        "hero/hero_break_panel.csb", "mainui/item_exhibition_view.csb",
    ]
    partner = lua / "partner_data.lua"
    base = partners(str(lua))["base"]
    stars = {key: row for key, row in star_rows(str(lua)).items() if str(row[0]) in base}
    breaks = table(partner, "Config.PartnerData.data_partner_brach")
    const = table(partner, "Config.PartnerData.data_partner_const")
    items = item_table(str(lua))
    random_heads = {quality: items[str(item)][1] for quality, item in const["random_hero_icon"]["val"]}
    presentation = {
        "stars": {key: [row[17], row[13], row[20][:1] != [1]] for key, row in stars.items()},
        "breaks": {key: [[attr for attr, _ in row["all_attr"]], row["skill_num"]] for key, row in breaks.items()},
        "randomHeads": random_heads,
    }

    skill_ids = set()
    unlocks = set()
    for key, row in breaks.items():
        prefix, step = key.rsplit("_", 1)
        prior = breaks.get(f"{prefix}_{int(step) - 1}")
        if prior and prior["skill_num"] < row["skill_num"]:
            unlocks.add(row["skill_num"])
    for row in stars.values():
        bid, star = row[:2]
        current = dict(row[13])
        next_star = stars.get(f"{bid}_{star + 1}")
        if not next_star:
            skill_ids.update(skill for slot, skill in row[13] if slot != 1)
        elif 6 <= star < 11:
            for slot, skill in next_star[13]:
                if slot != 1 and slot in current and current[slot] != skill:
                    skill_ids.update([current[slot], skill])
                    break
        skill_ids.update(skill for slot, skill in row[13] if slot in unlocks)
    skills = skill_rows(str(lua))
    resources = ["resource/hero/txt_cn_hero_temp_01.png", "resource/bigbg/bigbg_3.png"]
    resources.extend(f"resource/item/{icon}.png" for icon in sorted(set(random_heads.values())))
    resources.extend(f"resource/skillicon/{icon}.png"
                     for icon in sorted({str(skills[str(skill)][19]) for skill in skill_ids if str(skill) in skills}))

    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    models = [(effects[str(effect)], "action") for effect in (156, 274)]
    return layouts, resources, models, {"tables/hero_growth_ui.json": presentation}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="hero-growth-ui", layout_styles=True)

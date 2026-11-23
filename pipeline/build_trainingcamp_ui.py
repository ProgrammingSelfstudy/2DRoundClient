#!/usr/bin/env python3
"""Export the original training camp: ORIGINAL_ROOT BASE_RELEASE FRAGMENT."""

import re
import sys
from pathlib import Path

from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import Literal, table


def inputs(lua):
    lessons = table(lua / "training_camp_data.lua", "Config.TrainingCampData.data_info")
    const = table(lua / "training_camp_data.lua", "Config.TrainingCampData.data_const")
    groups, monsters = {}, {}
    for part in range(1, 4):
        path = lua / f"unit_data{part}.lua"
        groups.update(table(path, f"Config.UnitData{part}.data_unit1_table"))
        monsters.update(table(path, f"Config.UnitData{part}.data_unit2_table"))

    def group(unit):
        return Literal(groups[str(unit)]).value()

    def hero(mid, unit, pos):
        row = Literal(monsters[str(mid)]).value()
        return {"unit": unit, "pos": pos, "bid": int(row[12]), "camp": row[3], "lev": row[5], "star": row[15]}

    def lent(unit, pos=0):
        mid = next(mid for mid in group(unit)[11:16] if mid)
        return hero(mid, unit, pos)

    heads, pics, bids = set(), set(), set()
    for lesson in lessons:
        enemies = group(lesson.pop("target_id"))
        lesson["enemy"] = [hero(mid, mid, index) for index, mid in enumerate(enemies[11:16], 1) if mid]
        lesson["enemyName"] = enemies[1]
        lesson["enemyForm"] = enemies[16][0]
        lesson["pool"] = [lent(unit) for unit in lesson.pop("partner_id")]
        lesson["required"] = [lent(unit, pos) for unit, pos in lesson.pop("required_partner")]
        heads.update(row["bid"] for row in lesson["enemy"] + lesson["pool"] + lesson["required"] if row["star"] >= 5)
        pics.update(re.findall(r"(?:^|&&)img(\d+)(?:$|(?=&&))", lesson["message"]))
        bids.update(bid for bid, _ in lesson["reward"])
    forms = table(lua / "formation_data.lua", "Config.FormationData.data_form_data")
    positions = {str(row["type"]): {str(pos): cell for pos, cell in row["pos"]}
                 for row in (forms.values() if isinstance(forms, dict) else forms)}
    map_id = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["36"]["bid"]
    tips = table(lua / "training_camp_data.lua", "Config.TrainingCampData.data_camp_tips")
    art = {"lessons": lessons, "positions": positions, "map": map_id, "rules": const["tips_rule"]["desc"], "greeting": tips[0]["desc"],
           "completeTitle": const["tips_title"]["desc"], "completeText": const["tips_content"]["desc"]}
    layouts = [f"trainingcamp/trainingcamp_{name}.csb" for name in ("window", "main_window", "item", "tips_view")]
    maps = ["resource/trainingcamp/trainingcamp.plist", "resource/functionicon/icon_36.png",
            "resource/bigbg/bigbg_95.jpg", f"resource/bigbg/battle_bg/{map_id}/b_bg.jpg"]
    maps += [f"resource/bigbg/trainingcamp/trainingcamp_{img}.png" for img in sorted(pics, key=int)]
    maps += [f"resource/headicon/{bid}.png" for bid in sorted(heads)]
    items = item_table(str(lua))
    maps += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(bids) if str(bid) in items]
    return layouts, maps, [], {"tables/trainingcamp_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="trainingcamp-ui", layout_styles=True)

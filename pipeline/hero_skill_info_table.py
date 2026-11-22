#!/usr/bin/env python3
"""What the hero info window's skill page shows for every catalog hero, from the restored Lua tables:

  h  "<bid>_<star>" -> [skill bid, ...]   (partner_data.lua, data_partner_star_table, column 13, in the table's slot order)
  k  skill bid -> [name, description, icon, passive (0 or 1), open note]
       (skill_data*.lua, data_get_skill_table: 1 name, 8 type, 16 des, 17 open_desc, 19 icon)
  t  skill bid -> the SkillTips window's display level, cooldown, first round, rich text and ordered buff explanations

The icon is the file name under resource/skillicon (icons/skill/<icon>.webp in the release).

  python3 pipeline/hero_skill_info_table.py <lua dir ePoCrKQk.../> <out.json>
"""
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hero_skills_table import skill_rows, star_rows  # noqa: E402
from lua_ui_data import table as lua_table  # noqa: E402
from partners_table import table as partners  # noqa: E402

TAG = re.compile(r"<[^>]*>")  # the descriptions carry colour tags like <div fontcolor=45a536>..</div>


def skill_tip(row, buffs):
    # SkillTips.updateVo uses the first group of buff_des and skips IDs missing from data_get_buff.
    buff_ids = row[23][0] if row[23] else []
    statuses = [buffs[str(bid)] for bid in buff_ids if str(bid) in buffs]
    return {
        "level": row[27] if row[27] > 0 else row[5],
        "cd": row[7],
        "first": row[26],
        "description": row[16],
        "unlock": row[17],
        "next": row[18] if row[4] else "技能已满级",
        "buffs": [[status["name"], status["desc"]] for status in statuses],
    }


def table(lua_dir):
    skills, stars, base = skill_rows(lua_dir), star_rows(lua_dir), partners(lua_dir)["base"]
    buffs = lua_table(Path(lua_dir) / "skill_data.lua", "Config.SkillData.data_get_buff")
    h, k, tips = {}, {}, {}
    for key, row in stars.items():
        bid = key.split("_")[0]
        if bid not in base:
            continue
        ids = []
        for _slot, sid in row[13]:
            key_id = str(sid)
            sk = skills.get(key_id)
            if not sk:
                continue
            ids.append(sid)
            if key_id not in k:
                k[key_id] = [sk[1], TAG.sub("", sk[16]), str(sk[19]), 1 if sk[8] == "passive_skill" else 0, TAG.sub("", sk[17])]
                tips[key_id] = skill_tip(sk, buffs)
        h[key] = ids
    assert len(h) > 500 and len(k) > 500, (len(h), len(k))
    return {"h": h, "k": k, "t": tips}


if __name__ == "__main__":
    t = table(sys.argv[1])
    json.dump(t, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(t["h"]), "hero stars,", len(t["k"]), "skills")

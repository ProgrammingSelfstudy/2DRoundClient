#!/usr/bin/env python3
"""Export data_get_buff as [name, polarity, battle icon, join_type, group, on-add effect, release after playing, on-tick effect].

  python3 pipeline/buffs_table.py <restored Lua tables directory> <out.json>
"""
import json
from pathlib import Path
import sys

from lua_ui_data import table as lua_table


def table(lua_dir):
    rows = lua_table(Path(lua_dir) / "skill_data.lua", "Config.SkillData.data_get_buff")
    # BattleModel.addBuff admits persistent statuses and the special group 3211.
    return {bid: [row["name"], row["positive_or_negative"],
                  row["icon"] if row["is_passive"] == 1 or row["group"] == 3211 else 0,
                  row["join_type"], row["group"], row["res"] if row["is_passive"] == 1 else 0,
                  row["is_release"], row["efftive_effect"] if row["is_passive"] == 1 else 0] for bid, row in rows.items()}


if __name__ == "__main__":
    result = table(sys.argv[1])
    Path(sys.argv[2]).write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    print(len(result), "buffs")

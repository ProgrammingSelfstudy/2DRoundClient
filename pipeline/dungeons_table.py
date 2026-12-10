#!/usr/bin/env python3
"""The main-line stage table for the release: {id: [name, unit_id, hook_show_items, per_hook_items, lev_limit, next_id, quick_show_items]} from the restored
dungeon_data.lua (data_drama_dungeon_info_table; the field order is the one the file's own accessor assigns).

  python3 pipeline/dungeons_table.py <lua dir ePoCrKQk.../> <out.json>
"""
import json
import sys
from pathlib import Path

from lua_ui_data import Literal, table as lua_table

NAME, NEXT_ID, HOOK_SHOW, UNIT_ID, PER_HOOK, LEV_LIMIT, QUICK_SHOW = 0, 5, 9, 12, 14, 18, 17  # 0-based positions in a row


def table(lua_dir):
    rows = lua_table(Path(lua_dir) / "dungeon_data.lua", "Config.DungeonData.data_drama_dungeon_info_table")
    out = {}
    for ident, encoded in rows.items():
        row = Literal(encoded).value()
        out[ident] = [row[NAME], row[UNIT_ID], row[HOOK_SHOW], row[PER_HOOK], row[LEV_LIMIT], row[NEXT_ID], row[QUICK_SHOW]]
    return out


if __name__ == "__main__":
    t = table(sys.argv[1])
    json.dump(t, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(t), "stages")

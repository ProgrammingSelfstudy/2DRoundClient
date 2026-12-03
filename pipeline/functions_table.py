#!/usr/bin/env python3
"""The client's main-city function icon table for the release: {id: [icon, type, index, name, lev, open_type]} from the restored function_data.lua.
Open_type 1 icons open by player level alone; open_type 2 icons (activities) also need the server to say they are open (10922/10924/10923).
Icons with no "lev" condition (open_type 3 and the like) are left out. type is FunctionIconVo.type: 1 top row, 2 right column, 3 bottom row, 4 the folded bottom column, 5 left.

  python3 pipeline/functions_table.py <lua dir ePoCrKQk.../> <out.json>
"""
import json
import re
import sys


def table(lua_dir):
    src = open(f"{lua_dir}/function_data.lua", encoding="utf-8").read()
    src = src[src.index("Config.FunctionData.data_info = {"):src.index("Config.FunctionData.data_base")]
    out = {}
    for row in re.split(r"\n\t(?:\[\d+\] = )?\{\n", src)[1:]:
        field = lambda k: re.search(rf'\t\t{k} = "?([^\n",]*)"?,?\n', row).group(1)
        lev = re.search(r'activate = \{\s*\{\s*"lev",\s*(\d+)', row)
        if field("id") == "30" or field("open_type") not in ("1", "2") or field("is_show") != "1" or not lev:
            continue
        out[field("id")] = [field("icon_res"), int(field("type")), int(field("index")), field("icon_name"), int(lev.group(1)), int(field("open_type"))]
    return out


if __name__ == "__main__":
    t = table(sys.argv[1])
    json.dump(t, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(t), "function icons")

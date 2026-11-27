#!/usr/bin/env python3
"""Export the original 空岛冒险 and 水晶秘境 UI: ORIGINAL_ROOT BASE_RELEASE FRAGMENT SERVER_DATA_DIR.

Layouts, the adventure atlases, the room tiles (resource/adventure/img), the event pictures (resource/adventure/evt), the
event models and the item icons the windows show. The event table is not a plain Lua table in the restored client; it
comes from the server's adventure.json, which is extracted from the same adventure_data.lua (tools/extract_adventure.py).
The window backgrounds resource/adventure/background/<n>/{top,bottom,title}.png are not in the recovered package.
"""

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table

SERVER_DATA = None


def rows(data):
    return data.values() if isinstance(data, dict) else data


def inputs(lua):
    def adventure(name):
        return table(lua / "adventure_data.lua", f"Config.AdventureData.data_{name}")

    server = json.loads((SERVER_DATA / "adventure.json").read_text())
    events = server["events"]
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    activity = table(lua / "cross_ground_data.lua", "Config.CrossGroundData.data_adventure_activity")

    layouts = [f"adventure/adventure_{name}.csb" for name in (
        "main_window", "cell_item", "form_window", "evt_challenge_window", "evt_answer_start_view", "evt_answer_view",
        "evt_box_view", "evt_free_box_view", "evt_npc_view", "evt_other_npc_view", "evt_shop_view", "finger_guessing_view",
        "floor_result_window", "shot_kill_window", "use_hp_window", "box_reward_window", "box_reward_item", "shop_window",
    )]
    # 水晶秘境 (the crystal mine on floors 10, 20 …): AdventureMineWindow and its panels
    layouts += [f"adventure/adventure_mine_{name}.csb" for name in (
        "window", "item", "fight_panel", "fight_record_panel", "fight_record_item", "layer_panel", "layer_item",
        "fight_result_panel", "my_info_panel", "employ_item", "my_info_item",
    )]
    layouts.append("adventureactivity/adventureactivity_item.csb")  # the H5 entry card in 海贼试炼 (the original's 冒险 list item)
    resources = [f"resource/adventure/{name}.plist" for name in ("adventure", "adventurewindow")]
    resources.append("resource/adventureactivity/adventureactivity.plist")
    resources += [f"resource/adventure/{name}.plist" for name in ("adventuremine", "adventureminemgr")]
    resources += ["resource/quest/quest.plist", "resource/bigbg/adventure/adventure_mine_bg.jpg"]
    resources += [f"resource/bigbg/bigbg_{n}.png" for n in (88, 97, 98)]  # my mines, the fight result
    mines = server["mines"]
    resources += [f"resource/adventure/mine_icon/{name}.png" for name in sorted({m["res_id"] or "1001" for m in mines.values()})]
    # the pictures the event windows load in Lua: npc (18, 45), quiz (25, 47), rock paper scissors (21, 22)
    resources += [f"resource/bigbg/bigbg_{n}.png" for n in (18, 21, 22, 25, 45, 47)]
    resources += [f"resource/adventure/img/{n}.png" for n in range(1, 29)]
    pictures = sorted({res[1] for e in events.values() for res in (e.get("res_id") or []) if res[0] == 1})
    resources += [f"resource/adventure/evt/{name}.png" for name in pictures]

    resources += [f"resource/bigbg/battle_bg/{bid}/b_bg.jpg" for bid in sorted({row["battle_res_id"] for row in rows(adventure("battle_res"))})]

    models = {res[1] for e in events.values() for res in (e.get("res_id") or []) if res[0] == 2}
    models.update(e["effect_str"] for e in events.values() if e.get("effect_str"))
    models.update((effects["157"], effects["602"]))
    # the mine: the box track (108–110), a fight on a mine (186), a protected mine (E23014), the picked mine (E23015),
    # the result title (103)
    mine_cfg = server["mine"]
    models.update(effects[str(b["effect_id"])] for b in mine_cfg["data_box_reward"])
    models.update((effects["186"], effects["103"], "E23014", "E23015"))

    item_ids = {1, 3, 22, 72001, 10152, 37001}
    for e in events.values():
        item_ids.update(bid for bid, *_ in (e.get("box_show_item") or []) + (e.get("base_items") or []) + (e.get("lose") or []))
    item_ids.update(bid for bid, _ in activity["1"]["award"])
    for row in rows(adventure("round_reward_list")):
        item_ids.update(bid for bid, _ in row["items"])
    for m in mines.values():
        item_ids.update(bid for bid, *_ in m["base_items"] + m["hook_items"] + m["primary_loss"] + m["senior_loss"])
    for b in mine_cfg["data_box_reward"]:
        item_ids.update(bid for bid, _ in b["items"])
    for f in mine_cfg["data_floor_data"].values():
        item_ids.update(bid for bid, _ in f["min_produce"])
    items = item_table(str(lua))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in sorted(item_ids) if str(bid) in items]

    keep = ("evt_type", "res_id", "desc", "box_show_item", "lose", "base_items", "power", "face", "shadow", "effect_str",
            "handle_type", "unit_id", "effect")
    art = {
        "events": {key: {field: e.get(field) for field in keep} for key, e in events.items()},
        "units": {key: {"group": u["group"], "head": int(u["monsters"][0]["head"] or 0), "camp": u["monsters"][0]["camp"],
                        "lev": u["monsters"][0]["lev"]} for key, u in server["units"].items() if u["monsters"]},
        "battleRes": [row["battle_res_id"] for row in rows(adventure("battle_res"))],
        "answers": {key: row["desc"] for key, row in adventure("adventure_answer").items()},
        "options": adventure("adventure_kind_answer"),
        "npc": adventure("adventure_npc_data"),
        "skills": list(rows(adventure("skill_data"))),
        "roundRewards": list(rows(adventure("round_reward_list"))),
        "buffs": adventure("buff"),
        "explain": [row["desc"] for row in rows(adventure("explain"))],
        "floors": {str(row["id"]): row["name"] for row in rows(adventure("floor_reward"))},
        "maps": {str(row["id"]): row["res_id"] for row in rows(adventure("map"))},
        "const": {key: row["val"] for key, row in adventure("adventure_const").items()},
        "entry": {"desc": activity["1"]["desc"], "itemDesc": activity["1"]["item_desc"], "award": activity["1"]["award"]},
        "mine": {
            "const": {key: row["val"] for key, row in mine_cfg["data_const"].items()},
            "floors": {key: {"name": f["name"], "minProduce": f["min_produce"]} for key, f in mine_cfg["data_floor_data"].items()},
            "boxes": [{"num": b["num"], "items": b["items"], "effect": effects[str(b["effect_id"])]} for b in mine_cfg["data_box_reward"]],
            "attenuation": {key: row["dec_rate"] for key, row in mine_cfg["data_attenuation_reward"].items()},
            "unlock": [row["open_cond"] for row in mine_cfg["data_mine_unlock_info"]],
            "explain": [row["desc"] for row in rows(table(lua / "adventure_mine_data.lua", "Config.AdventureMineData.data_explain"))],
            "mines": {key: {field: m[field] for field in ("name", "star", "base_items", "hook_items", "max_time", "primary_loss",
                                                         "senior_loss", "res_id")} for key, m in mines.items()},
            "fightEffect": effects["186"], "resultEffect": effects["103"],
        },
        "enterEffect": effects["157"],
        "boxEffect": effects["602"],
    }
    return layouts, resources, [(name, None) for name in sorted(models)], {"tables/adventure_ui.json": art}


if __name__ == "__main__":
    original, base, output = (Path(arg).resolve() for arg in sys.argv[1:4])
    SERVER_DATA = Path(sys.argv[4]).resolve()
    build(original, base, output, inputs=inputs, group="adventure-ui", layout_styles=True)

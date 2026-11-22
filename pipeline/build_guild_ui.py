#!/usr/bin/env python3
"""Export the original guild, career training and guild boss screens.

Usage: build_guild_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
Requires Pillow and LuaJIT, as in the other recovered UI exporters.
"""
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build
from items_table import table as item_table
from lua_ui_data import table


LUA_UNITS = """
Config = {}
function TI18N(s) return s end
for _, file in ipairs({"unit_data1", "unit_data2", "unit_data3", "unit_data", "guild_dun_data", "battle_act_data"}) do
  dofile(arg[1] .. "/" .. file .. ".lua")
end
local seen = {}
local function unit(id)
  if not id or id == 0 or seen[id] then return end
  seen[id] = true
  local u = Config.UnitData.data_unit(id)
  if not u then return end
  local scale = Config.BattleActData.data_get_model_show_scale[u.body_id] or 1000
  print(id, u.body_id, u.model_size or 1000, scale)
  for _, key in ipairs({"monster1", "monster2", "monster3", "monster4", "monster5", "boss_id"}) do
    unit(u[key])
  end
end
for _, boss in pairs(Config.GuildDunData.data_guildboss_list) do unit(boss.combat_id) end
"""


def inputs(lua):
    guild = lua / "guild_data.lua"
    dun = lua / "guild_dun_data.lua"
    scene = table(guild, "Config.GuildData.data_guild_scene_icon")
    levels = table(guild, "Config.GuildData.data_guild_lev")
    constants = table(guild, "Config.GuildData.data_const")
    donate = table(guild, "Config.GuildData.data_donate")
    donate_boxes = table(guild, "Config.GuildData.data_donate_box")
    boss_rows = table(dun, "Config.GuildDunData.data_guildboss_list")
    buffs = table(dun, "Config.GuildDunData.data_buff_data")
    chapters = table(dun, "Config.GuildDunData.data_chapter_reward")
    buys = table(dun, "Config.GuildDunData.data_buy_count")
    effects = table(lua / "effect_data.lua", "Config.EffectData.data_effect_info")
    battle_map = table(lua / "battle_bg_data.lua", "Config.BattleBgData.data_info")["9"]["bid"]
    unit_data = subprocess.run(["luajit", "-", str(lua)], input=LUA_UNITS, text=True, check=True, capture_output=True)
    units, show = {}, {}
    for line in unit_data.stdout.splitlines():
        bid, model, model_scale, show_scale = line.split("\t")
        if model and model != "0":
            units[bid] = [model, int(model_scale)]
            show[bid] = [model, int(show_scale)]

    layouts = [
        "common/common_window_tab.csb", "common/common_window_2.csb", "common/common_alert.csb",
        "guild/guild_new_main_window.csb", "guild/guild_list_panel.csb", "guild/guild_list_item.csb",
        "guild/guild_create_panel.csb", "guild/guild_search_panel.csb", "guild/guild_member_window.csb",
        "guild/guild_member_item.csb", "guild/guild_apply_window.csb", "guild/guild_apply_item.csb",
        "guild/guild_apply_set_window.csb", "guild/guild_change_sign_window.csb",
        "guild/guild_change_name_window.csb", "guild/guild_operation_post_window.csb",
        "guild/guild_notice_window.csb", "guild/guild_donate_window.csb", "guild/guild_donate_item.csb",
        "guildskill/guildskill_main_window.csb", "hero/hero_reset_offer_panel.csb",
        "guildboss/guildboss_main_window.csb", "guildboss/guildboss_preview_window.csb",
        "guildboss/guildboss_preview_item.csb", "guildboss/guildboss_result_window.csb",
        "guildboss/guildboss_result_dpsrank_window.csb", "guildboss/guildboss_result_dpsrank_item.csb",
        "guildboss/guildboss_rank_window.csb", "rank/rank_window.csb",
    ]
    resources = [
        "resource/guild/guild.plist", "resource/bigbg/guild/guild_bg_1.jpg",
        "resource/guildskill/guildskill.plist", "resource/guildskill/guild_skill_bg.jpg",
        "resource/guildboss/guildboss.plist", "resource/bigbg/rank/rank_2.png",
        "resource/bigbg/bigbg_2.jpg", "resource/bigbg/bigbg_3.png",
        f"resource/bigbg/battle_bg/{battle_map}/b_bg.jpg",
    ]
    resources += [f"resource/bigbg/guildboss/{name}.png" for name in sorted({row["bg_res"] for row in boss_rows.values()})]
    resources += [f"resource/headicon/{bid}.png" for bid in sorted({row["head_icon"] for row in boss_rows.values()})]
    items = item_table(str(lua))
    resources += [f"resource/item/{items[str(bid)][1]}.png" for bid in (1, 3, 10, 16, 10020) if str(bid) in items]
    box_effects = [effects[str(row["effect_id"])] for row in donate_boxes]
    # The Lua effect names are in EffectData; the career wheel uses its model ID directly.
    result_effect = effects["103"]
    models = [("E27951", "action"), (result_effect, "action"), *((effect, "action") for effect in box_effects)]
    models += [(name, "show") for name in sorted({model[0] for model in show.values()})]
    art = {
        "scene": {str(row["type"]): row for row in scene if row["res_type"] == 1 and row["type"] in (2, 4, 8)},
        "levels": levels,
        "renameGold": constants["rename_gold"]["val"],
        "donations": [row["desc"] for row in donate],
        "donateBoxes": box_effects,
        "buffs": [row["desc"] for row in buffs],
        "bosses": {bid: {"background": row["bg_res"], "face": row["head_icon"], "model": show.get(str(row["combat_id"]))}
                   for bid, row in boss_rows.items()},
        "chapters": [{"title": row["chapter_name"], "boss": row["show_id"]} for row in chapters],
        "buyLimit": len(buys),
        "battleMap": battle_map,
        "resultEffect": result_effect,
        "rankRewards": table(dun, "Config.GuildDunData.data_rank_reward"),
        "units": units,
    }
    return layouts, resources, models, {"tables/guild_ui.json": art}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="guild-ui", layout_styles=True)

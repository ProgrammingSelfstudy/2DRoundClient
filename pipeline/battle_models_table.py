#!/usr/bin/env python3
"""The battle model table for the release, read by running the restored Lua data files in LuaJIT (their row layouts differ by file, so the
files' own accessors are the reliable reader):
  b: "<unit id>" -> head_icon of the stage unit's boss, the picture resource/headicon/b<head_icon>.jpg the stage page shows
  p: "<bid>_<star>" -> Spine model of a hero (Config.PartnerData.data_partner_star res_id)
  u: "<unit id>" -> [body model, model_size in thousandths] for the units in story and territory stages
  With selection="auras", export fight_effect by hero/star, unit and skin, plus skin overrides for buff effect entities.

  python3 pipeline/battle_models_table.py <lua dir ePoCrKQk.../> <out.json>
"""
import json
import subprocess
import sys
import tempfile

LUA = r'''
local dir = arg[1]
Config = {}
function TI18N(s) return s end
for _, f in ipairs({"unit_data1", "unit_data2", "unit_data3", "unit_data", "partner_data", "dungeon_data", "partner_skin_data"}) do
  dofile(dir .. "/" .. f .. ".lua")
end
local out, seen = {p = {}, u = {}}, {}
if arg[2] == "auras" then
  out.s, out.fx = {}, {}
  local function keep(dst, key, effect)
    if effect and effect ~= "" then dst[tostring(key)] = effect end
  end
  for key in pairs(Config.PartnerData.data_partner_star_table) do
    keep(out.p, key, Config.PartnerData.data_partner_star(key).fight_effect)
  end
  for _, part in ipairs({Config.UnitData1, Config.UnitData2, Config.UnitData3}) do
    for _, rows in ipairs({part.data_unit1_table, part.data_unit2_table}) do
      for id in pairs(rows) do
        if not seen[id] then
          seen[id] = true
          keep(out.u, id, Config.UnitData.data_unit(id).fight_effect)
        end
      end
    end
  end
  for id, skin in pairs(Config.PartnerSkinData.data_skin_info) do keep(out.s, id, skin.fight_effect) end
  for key, override in pairs(Config.PartnerSkinData.data_bufftospine) do
    if override.effect_bid ~= 0 then out.fx[key] = override.effect_bid end
  end
else
  local function unit(id)
    if not id or id == 0 or seen[id] then return end
    seen[id] = true
    local u = Config.UnitData.data_unit(id)
    if not u then return end
    out.u[tostring(id)] = {u.body_id, u.model_size or 1000}
    for _, k in ipairs({"monster1", "monster2", "monster3", "monster4", "monster5", "boss_id"}) do unit(u[k]) end
  end
  out.b = {}
  for id, _ in pairs(Config.DungeonData.data_drama_dungeon_info_table) do
    local d = Config.DungeonData.data_drama_dungeon_info(id)
    if d then
      unit(d.unit_id)
      local u = Config.UnitData.data_unit(d.unit_id)
      local boss = u and Config.UnitData.data_unit(u.boss_id)
      if boss and boss.head_icon then out.b[tostring(d.unit_id)] = boss.head_icon end
    end
  end
  local territory_path = dir .. "/element_temple_data.lua"
  local territory_file = io.open(territory_path, "r")
  if territory_file then
    territory_file:close()
    dofile(territory_path)
    for _, group in pairs(Config.ElementTempleData.data_customs) do
      for _, stage in pairs(group) do unit(stage.unit_id) end
    end
  end
  for key, _ in pairs(Config.PartnerData.data_partner_star_table) do
    local s = Config.PartnerData.data_partner_star(key)
    if s then out.p[key] = s.res_id end
  end
end
local function enc(v)
  if type(v) == "table" then
    if #v > 0 then local t = {}; for i, x in ipairs(v) do t[i] = enc(x) end; return "[" .. table.concat(t, ",") .. "]" end
    local t = {}; for k, x in pairs(v) do t[#t + 1] = string.format("%q:%s", tostring(k), enc(x)) end; return "{" .. table.concat(t, ",") .. "}"
  elseif type(v) == "string" then return '"' .. v:gsub('"', '\\"') .. '"' end
  return tostring(v)
end
io.write(enc(out))
'''


def table(lua_dir, selection="models"):
    with tempfile.NamedTemporaryFile("w", suffix=".lua") as f:
        f.write(LUA)
        f.flush()
        r = subprocess.run(["luajit", f.name, lua_dir, selection], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(r.stderr)
    return json.loads(r.stdout)


if __name__ == "__main__":
    t = table(sys.argv[1])
    json.dump(t, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(t["p"]), "hero models,", len(t["u"]), "units")

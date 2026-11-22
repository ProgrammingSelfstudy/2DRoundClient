#!/usr/bin/env python3
"""What the hero info window's train panel needs to show a hero's levelling, from the restored partner_data.lua:
  lev    [per level, index lev-1] the items a level costs: [[item bid, quantity], ...]   (data_partner_lev, expend)
  brach  "<type>_<break_id>_<break>" -> [lev_max, 1 when the step has an extra condition, skill_num: skill slots open]   (data_partner_brach)
  base   "<bid>" -> [type, break_id, introduce_str]                                       (data_partner_base)
  star   "<bid>_<star>" -> lev_max of that star                                           (data_partner_star_table, column 14)
  pokedex "<bid>_<star>" -> read-only catalogue stats, level, break step, and battle power

  python3 pipeline/hero_growth_table.py <lua dir ePoCrKQk.../> <out.json>
"""
import json
import math
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves the script's folder off the path
from lua_ui_data import Literal, table as lua_table
from partners_table import removed_from_h5


SHOW_ATTRS = ("atk", "def", "hp", "speed", "crit_rate", "crit_ratio", "hit_magic", "dodge_magic",
              "tenacity", "hit_rate", "res", "dodge_rate", "cure", "be_cure", "dam")
DETAIL_ONLY = ("dam_p", "dam_s", "res_p", "res_s")


def pokedex_table(lua_dir, heroes, removed):
    partner = Path(lua_dir) / "partner_data.lua"
    weights = lua_table(Path(lua_dir) / "attr_data.lua", "Config.AttrData.data_power")
    limits = dict(lua_table(partner, "Config.PartnerData.data_partner_const")["advanced_limit"]["val"])
    stats = {}
    for key, literal in lua_table(partner, "Config.PartnerData.data_partner_show_table").items():
        if key.partition("_")[0] in removed:
            continue
        # data_partner_show has bid, lev, star, the 15 attributes above, then a skill list.
        bid, level, star, *values, _skills = Literal(literal).value()
        if key != f"{bid}_{star}" or len(values) != len(SHOW_ATTRS):
            raise ValueError(f"Invalid catalogue entry {key}")
        stats[key] = dict(bid=bid, lev=level, star=star, break_lev=limits.get(star, 0), **dict(zip(SHOW_ATTRS, values)))

    # The APK has no catalogue row for certain heroes. HeroModel.getMockHeroVoByBid
    # uses that hero's own untrained base attributes at its initial star.
    base_attrs = lua_table(partner, "Config.PartnerData.data_partner_attr")
    for bid, hero in heroes.items():
        star = hero["init_star"]
        key = f"{bid}_{star}"
        if key not in stats:
            native = base_attrs[bid]
            attrs = {k: native.get(k, 0) for k in SHOW_ATTRS + DETAIL_ONLY}
            attrs["hp"] = native["hp_max"]
            stats[key] = dict(bid=int(bid), lev=1, star=star, break_lev=0, **attrs)

    for row in stats.values():
        row["hp_max"] = row["hp"]
        for key in DETAIL_ONLY:
            row.setdefault(key, 0)  # HeroTipsAttrPanel displays an absent attribute as zero.
        # PartnerCalculate.calculatePower gives each attribute its configured weight per 1000.
        total = sum((row[key] - rule["not_to_power"]) * rule["power"] for key, rule in weights.items() if key in row)
        row["power"] = math.ceil(total / 1000)
    return stats


def top_fields(row):
    """the top-level fields of a Lua table literal's text ({...} stripped): split on commas outside braces and quotes"""
    out, depth, quote, cur = [], 0, False, ""
    text = row[1:-1].replace('\\"', "\x00")
    for ch in text:
        if ch == "\x00":
            cur += ch
            quote = not quote
        elif quote:
            cur += ch
        elif ch == "{":
            depth += 1
            cur += ch
        elif ch == "}":
            depth -= 1
            cur += ch
        elif ch == "," and depth == 0:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    out.append(cur.strip())
    return out


def block(src, name):
    i = src.index(f"Config.PartnerData.{name} = {{")
    return src[i:src.index("\n}\n", i)]


def table(lua_dir):
    src = open(f"{lua_dir}/partner_data.lua", encoding="utf-8").read()
    lev = []
    for m in re.finditer(r"\n\t\{\n\t\tlev = (\d+),\n\t\texpend = \{((?:\n\t\t\t\{\n\t\t\t\t\d+,\n\t\t\t\t\d+,\n\t\t\t\},?)*)\n\t\t\},", block(src, "data_partner_lev")):
        nums = [int(x) for x in re.findall(r"\d+", m.group(2))]
        assert int(m.group(1)) == len(lev) + 1, m.group(1)
        lev.append([[nums[i], nums[i + 1]] for i in range(0, len(nums), 2)])
    brach = {}
    for m in re.finditer(r'\n\t\["(\d+_\d+_\d+)"\] = \{(.*?)\n\t\},?', block(src, "data_partner_brach"), re.S):
        body = m.group(2)
        brach[m.group(1)] = [int(re.search(r"lev_max = (\d+)", body).group(1)), 0 if re.search(r"\n\t\tlimit = \{\},", body) else 1,
                              int(re.search(r"skill_num = (\d+)", body).group(1))]
    heroes = lua_table(Path(lua_dir) / "partner_data.lua", "Config.PartnerData.data_partner_base")
    removed = {bid for bid, hero in heroes.items() if removed_from_h5(hero.get("camp_type"), hero["name"])}
    heroes = {bid: hero for bid, hero in heroes.items() if bid not in removed}
    base = {bid: [hero.get("type", 4), hero.get("break_id", 0), hero.get("introduce_str", "")] for bid, hero in heroes.items()}
    star = {}
    for m in re.finditer(r'\n\t\["(\d+_\d+)"\] = "(\{.*\})",?', block(src, "data_partner_star_table")):
        key = m.group(1)
        if key.partition("_")[0] not in removed:
            star[key] = int(top_fields(m.group(2))[14])
    assert len(lev) > 300 and len(brach) > 20 and len(base) > 150 and len(star) > 400, (len(lev), len(brach), len(base), len(star))
    return {"lev": lev, "brach": brach, "base": base, "star": star, "pokedex": pokedex_table(lua_dir, heroes, removed)}


if __name__ == "__main__":
    t = table(sys.argv[1])
    json.dump(t, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(len(t["lev"]), "levels,", len(t["brach"]), "break steps,", len(t["base"]), "heroes,", len(t["star"]), "stars")

"""The original online reward tiers and god-skill unlock/upgrade UI tables."""
from pathlib import Path
from lua_ui_data import table, Literal
from hero_skills_table import skill_rows


def tables(lua_root):
    root = Path(lua_root)
    source = root / "hallows_data.lua"
    get = lambda name: table(source, "Config.HallowsData." + name)
    base, tasks = get("data_base"), get("data_task")
    info = {k: Literal(v).value() for k, v in get("data_info_table").items()}
    skill_up = {k: Literal(v).value() for k, v in get("data_skill_up_table").items()}
    skills = skill_rows(root)
    skill_ids = sorted({v[1] for v in skill_up.values()})
    hallows = {
        "base": base,
        "tasks": tasks,
        "info": {k: {"attr": v[3], "loss": v[4], "max_lucky": v[5]} for k, v in info.items()},
        "skill_up": {k: {"lose": v[0], "skill_bid": v[1], "lev_limit": v[2]} for k, v in skill_up.items()},
        "skills": {str(k): {"name": skills[str(k)][1], "atk": skills[str(k)][15], "desc": skills[str(k)][16], "icon": str(skills[str(k)][19])} for k in skill_ids},
        "refine_dps": [[v["add_dps"] for v in levels] for levels in table(root / "hallows_refine_data.lua", "Config.HallowsRefineData.data_refine")],
        "max_lev": get("data_max_lev"),
        "skill_max_lev": get("data_skill_max_lev"),
        "rule": get("data_const")["game_rule"]["desc"],
        "open": get("data_const")["hallows_open"]["val"],
    }
    tiers = table(root / "misc_data.lua", "Config.MiscData.data_get_time_items")
    assert len(base) == 5 and len(tasks) == 20 and len(info) == 120 and len(tiers) == 12
    return {"tables/hallows_ui.json": hallows, "tables/online_gift.json": tiers}

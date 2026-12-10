#!/usr/bin/env python3
"""Export the recovered peak championship lobby, records panel and their original assets.

Usage: build_peak_tournament_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

from build_campaign_ui import build


def inputs(_lua):
    layouts = [
        f"arenapeakchampion/arenapeakchampion_{name}.csb"
        for name in ("main_window", "mymatch_panel", "mymatch_tab_record")
    ]
    layouts += ["rank/rank_item.csb", "common/common_explain_view.csb"]
    resources = [
        "resource/bigbg/elitematch/elitematch_matching_bg.jpg",
        "resource/arenapeakchampion/arenapeak_mian.plist",
        "resource/arenapeakchampion/arenapeak_guessing.plist",
    ]
    return layouts, resources, [("E27401", "action"), ("E27405", "action")], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs,
          group="peak-tournament-ui", layout_styles=True)

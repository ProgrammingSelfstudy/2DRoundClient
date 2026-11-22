#!/usr/bin/env python3
"""Export recovered H5 social windows and the images used by Lua-built chat.

Usage: build_social_ui.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from build_campaign_ui import build


def inputs(_lua):
    layouts = [
        "common/common_window_2.csb", "common/common_window_tab.csb", "common/common_tab_btn.csb",
        "friend/firend_list_panel.csb", "friend/friend_apply_panel.csb", "friend/friend_black_panel.csb",
        "friend/friend_award_panel.csb", "friend/friend_find_panel.csb", "friend/friend_item.csb",
        "friend/friend_check_info.csb", "common/common_alert.csb",
    ]
    resources = [
        "resource/common/common.plist", "resource/mainui/mainui.plist",
        "resource/friend/friend.plist", "resource/friendinfo/friendinfo.plist",
        "resource/bigbg/bigbg_2.jpg", "resource/bigbg/bigbg_3.png", "resource/bigbg/pattern/pattern_3.png",
        "resource/headcircle/txt_cn_headcircle_0.png", "resource/num/battle_num.plist",
        "resource/functionicon/icon_1.png",
    ]
    return layouts, resources, [], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="social-ui", layout_styles=True)

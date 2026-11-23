#!/usr/bin/env python3
"""Export original item icons into an H5 overlay.

Usage: build_item_icons.py ORIGINAL_ROOT BASE_RELEASE FRAGMENT
"""

import sys
from pathlib import Path

sys.dont_write_bytecode = True
from build_campaign_ui import ImageThumbnailFallback, build
from items_table import table as item_table


HOME_PET_PHOTO = 34


def item_icon_resources(lua):
    """Use the collection's homepet_item/<icon>.jpg lookup for photo-only icons."""
    items = item_table(str(lua)).values()
    icons = {icon for _, icon, *_ in items if icon}
    if not icons:
        raise ValueError(f"No item icon numbers found under {lua}")
    non_photo_icons = {icon for _, icon, item_type, *_ in items if item_type != HOME_PET_PHOTO}
    resources = []
    for icon in sorted(icons):
        primary = f"resource/item/{icon}.png"
        if icon in non_photo_icons:
            resources.append(primary)
        else:
            resources.append(ImageThumbnailFallback(primary, f"resource/homepet_item/{icon}.jpg", (105, 105)))
    return resources


def inputs(lua):
    return [], item_icon_resources(lua), [], {}


if __name__ == "__main__":
    build(*(Path(arg).resolve() for arg in sys.argv[1:4]), inputs=inputs, group="icons-item")

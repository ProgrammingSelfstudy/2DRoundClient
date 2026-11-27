#!/usr/bin/env python3
"""Dump the whole node tree of a .csb as JSON: what a UI has to be rebuilt from. Read-only. Layout of the file: see csb.py.

Per node: class, name, pos, scale, anchor, size (WidgetOptions slots 7, 8, 9, 11), visible (slot 4, only when false), flip ([x, y] from slots 12, 13, only when set), resources (any ResourceData table of the options),
strings (any plain string field of the options, e.g. the text of a Text node), s9 (nine-slice: capInsets x,y,w,h = the stretchable middle
rectangle, the size it is stretched to, and whether it is on; ImageView slots 2/3/4, Button slots 9/10/11) and children. Positions are in the parent's own space with
its bottom-left as origin, as Cocos Studio writes them.

  python3 pipeline/csb_tree.py <restored-source-root> <reports-dir> <csb logical path suffix, e.g. login/user_panel.csb> [out.json]
"""
import json
import os
import struct
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fb import Buf  # noqa: E402
from csb import resource, pair  # noqa: E402


def color(b, field):
    if field is None:
        return [255, 255, 255, 255]
    alpha, red, green, blue = b.b[field:field + 4]
    return [red, green, blue, alpha]


def flips(b, wt):
    """WidgetOptions flipX/flipY (slots 12, 13): [x, y] as 0/1 when either is set, else None. A flipped node is mirrored on top of its scale."""
    x, y = (b.field(wt, slot) for slot in (12, 13))
    x, y = int(x is not None and b.b[x] != 0), int(y is not None and b.b[y] != 0)
    return [x, y] if x or y else None


def node(b, t, styles=False):
    cn = b.string(b.field(t, 0))
    n = {"class": cn, "name": "", "pos": None, "scale": None, "anchor": None, "size": None, "res": [], "strings": [], "s9": None, "children": []}
    opt = b.field(t, 2)
    if opt is not None:
        d = b.field(b.table(opt), 0)
        if d is not None:
            dt = b.table(d)
            wt = dt if cn == "Node" else (b.table(b.field(dt, 0)) if b.field(dt, 0) is not None else None)
            if wt is not None:
                p = b.field(wt, 0)
                n["name"] = b.string(p) if p else ""
                vis = b.field(wt, 4)  # WidgetOptions visible, true when absent; written only when false
                if vis is not None and not b.b[vis]:
                    n["visible"] = False
                for key, slot in (("pos", 7), ("scale", 8), ("anchor", 9), ("size", 11)):
                    v = pair(b, wt, slot)
                    n[key] = [round(v[0], 2), round(v[1], 2)] if v else None
                flip = flips(b, wt)
                if flip:
                    n["flip"] = flip
                if styles:
                    rotation = pair(b, wt, 2)
                    if rotation and rotation[0] == rotation[1] and rotation[0]:
                        n["angle"] = round(-rotation[0], 2)
                    if cn == "Text" and (font := b.field(dt, 3)) is not None:
                        n["textStyle"] = {"size": b.u32(font), "color": color(b, b.field(wt, 10))}
                        outline, width = b.field(dt, 11), b.field(dt, 13)
                        if outline is not None and b.b[outline] and width is not None:
                            n["textStyle"]["outline"] = [color(b, b.field(dt, 12)), b.u32(width)]
                    if cn == "Panel" and (fill := b.field(dt, 6)) is not None and b.u32(fill) == 1:
                        rgba = color(b, b.field(dt, 3))
                        opacity = b.field(dt, 7)
                        n["fill"] = rgba[:3] + [b.b[opacity] if opacity is not None else 255]
            if cn in ("ImageView", "Button") or (styles and cn == "Panel"):
                cap_slot, size_slot, on_slot = (2, 3, 4) if cn == "ImageView" else (9, 10, 11)
                c, z, e = b.field(dt, cap_slot), b.field(dt, size_slot), b.field(dt, on_slot)
                if c is not None and e is not None:
                    cap = [round(struct.unpack_from("<f", b.b, c + 4 * k)[0], 2) for k in range(4)]
                    sz = [round(struct.unpack_from("<f", b.b, z + 4 * k)[0], 2) for k in range(2)] if z is not None else None
                    n["s9"] = {"cap": cap, "size": sz, "on": bool(b.b[e])}
            if cn != "Node":
                for i in range(1, b.slots(dt)):
                    o = b.field(dt, i)
                    if o is None:
                        continue
                    r = resource(b, o)
                    if r:
                        n["res"].append({"slot": i, "path": r[0], "plist": r[1]})
                        continue
                    try:  # a plain string field (the text of a Text node, a font name...)
                        s = b.string(o)
                        if s and all(c >= " " or c in "\n\t" for c in s) and len(s) < 200:
                            n["strings"].append({"slot": i, "text": s})
                    except Exception:
                        pass
    ch = b.field(t, 1)
    if ch is not None:
        base, cnt = b.vec(ch)
        n["children"] = [node(b, b.table(base + 4 * k), styles) for k in range(cnt)]
    return n


def tree(path, *, styles=False):
    with open(path, "rb") as source:
        b = Buf(source.read())
    return node(b, b.table(b.field(b.root(), 3)), styles)


def show(n, ind=0):
    res = ",".join(f"{r['path']}" for r in n["res"])
    strs = ",".join(repr(s["text"]) for s in n["strings"])
    print("  " * ind + f"{n['class']} '{n['name']}' pos={n['pos']} size={n['size']} anchor={n['anchor']}" + (f" res=[{res}]" if res else "") + (f" s9={n['s9']}" if n["s9"] else "") + (f" str=[{strs}]" if strs else ""))
    for c in n["children"]:
        show(c, ind + 1)


if __name__ == "__main__":
    root, rep, want = sys.argv[1:4]
    found = json.load(open(f"{rep}/resmap.json"))["found"]
    hashes = [h for h, p in found.items() if p.endswith(want)]
    if not hashes:
        raise SystemExit(f"no csb ending in {want}")
    pkg = os.path.join(root, "outputs/apk-extracted/assets/HASH")
    h = hashes[0]
    t = tree(os.path.join(pkg, h[0], h + ".csb"))
    if len(sys.argv) > 4:
        json.dump({"csb": found[h], "root": t}, open(sys.argv[4], "w"), ensure_ascii=False, indent=1)
    show(t)

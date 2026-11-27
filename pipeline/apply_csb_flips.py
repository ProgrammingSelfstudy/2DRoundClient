#!/usr/bin/env python3
"""Add the original flipX/flipY to the layouts of an existing release, as a fragment for apply_release_overlay.py.

csb_tree.py exports "flip" since 2026-11-27; layouts exported before lack it, so mirrored pictures (the left curtain of the endless
trial, tab buttons drawn from one half...) render unmirrored. This reads every layout of BASE whose manifest "src" is a .csb, walks
it side by side with the original .csb (children in the same order, matched by class and name) and writes the layouts that gain a
flip into FRAGMENT. Nodes a build script added or removed are left alone; a layout whose tree does not line up is reported.

  python3 pipeline/apply_csb_flips.py <restored-source-root> <reports-dir> BASE FRAGMENT
  python3 pipeline/apply_release_overlay.py BASE FRAGMENT <empty-tables-dir> OUTPUT --version VERSION
"""
import hashlib
import json
import os
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from csb_tree import tree  # noqa: E402


def merge(layout, original, where, report):
    """Copy flips from original onto layout where the two trees line up; return the number of nodes changed."""
    if layout.get("class") != original["class"] or layout.get("name") != original["name"]:
        report.append(f"{where}: {layout.get('class')}/{layout.get('name')} != {original['class']}/{original['name']}")
        return 0
    changed = 0
    if original.get("flip") and layout.get("flip") != original["flip"]:
        layout["flip"] = original["flip"]
        changed += 1
    kids, source = layout.get("children") or [], original["children"]
    if len(kids) != len(source):
        # a build script may have dropped or added nodes: match the remaining ones by name when names are unique
        names = [c["name"] for c in source]
        by_name = {c["name"]: c for c in source if c["name"] and names.count(c["name"]) == 1}
        for child in kids:
            match = by_name.get(child.get("name"))
            if match:
                changed += merge(child, match, f"{where}/{child.get('name')}", report)
        return changed
    for child, match in zip(kids, source):
        changed += merge(child, match, f"{where}/{child.get('name')}", report)
    return changed


def main(root, reports, base, fragment):
    found = json.loads((reports / "resmap.json").read_text())["found"]
    by_path = {p: h for h, p in found.items()}
    manifest = json.loads((base / "manifest.web.json").read_text())
    files, report, nodes = {}, [], 0
    for logical, entry in sorted(manifest["files"].items()):
        src = entry.get("src", "")
        if not (logical.startswith("layouts/") and logical.endswith(".json") and src.endswith(".csb")):
            continue
        h = by_path.get(src)
        if not h:
            report.append(f"{logical}: no csb for {src}")
            continue
        original = tree(str(root / "outputs/apk-extracted/assets/HASH" / h[0] / (h + ".csb")))
        blob = base / "f" / entry["hash"][:2] / (entry["hash"] + "." + entry["ext"])
        layout = json.loads(blob.read_text())
        # a few releases store {"csb":..., "root":...}; the shipped layouts are the bare root node
        body = layout["root"] if "root" in layout and "class" not in layout else layout
        changed = merge(body, original, logical, report)
        if not changed:
            continue
        nodes += changed
        data = json.dumps(layout, ensure_ascii=False, separators=(",", ":")).encode()
        digest = hashlib.sha256(data).hexdigest()[:20]
        out = fragment / "f" / digest[:2]
        out.mkdir(parents=True, exist_ok=True)
        (out / f"{digest}.json").write_bytes(data)
        files[logical] = {**entry, "hash": digest, "bytes": len(data)}
    fragment.mkdir(parents=True, exist_ok=True)
    (fragment / "manifest.web.json").write_text(json.dumps({"version": "csb-flips", "files": files}, ensure_ascii=False, indent=1))
    for line in report:
        print("skip:", line)
    print(f"{len(files)} layouts, {nodes} flipped nodes -> {fragment}")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    main(*(Path(arg) for arg in sys.argv[1:]))

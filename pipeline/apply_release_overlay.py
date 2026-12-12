#!/usr/bin/env python3
"""Create a new immutable release from a verified base, recovered assets and regenerated tables.

Usage: apply_release_overlay.py BASE FRAGMENT TABLES OUTPUT [--version VERSION]
The original release is never edited; existing content-addressed blobs are hard-linked.
"""
from argparse import ArgumentParser
import errno
import hashlib
import json
import os
from pathlib import Path


def build(base, fragment, tables, output, *, version=None, preserve_existing=False, report=True):
    assert not output.exists(), f"Release already exists: {output}"
    manifest = json.loads((base / "manifest.web.json").read_text())
    overlay = json.loads((fragment / "manifest.web.json").read_text())
    # A base or fragment may predate the retirement of the H5 city scanner.
    for package in (manifest, overlay):
        package["files"].pop("icons/function/icon_108.webp", None)
    output.mkdir(parents=True)

    def install(source, entry):
        blob = source / "f" / entry["hash"][:2] / (entry["hash"] + "." + entry["ext"])
        data = blob.read_bytes()
        assert len(entry["hash"]) in (20, 64) and len(data) == entry["bytes"] and hashlib.sha256(data).hexdigest().startswith(entry["hash"]), blob
        dest = output / blob.relative_to(source)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            try:
                os.link(blob, dest)
            except OSError as error:
                if error.errno not in {errno.EXDEV, errno.EPERM, errno.EACCES}:
                    raise
                # Read-only source volumes and cross-device staging cannot hard-link.
                dest.write_bytes(data)

    for entry in manifest["files"].values():
        install(base, entry)
    additions = 0
    for logical, entry in overlay["files"].items():
        if preserve_existing and logical in manifest["files"]:
            continue
        install(fragment, entry)
        manifest["files"][logical] = entry
        additions += 1
    def put_table(logical, data):
        digest = hashlib.sha256(data).hexdigest()
        dest = output / "f" / digest[:2] / (digest + ".json")
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            dest.write_bytes(data)
        manifest["files"][logical] = {**manifest["files"][logical], "hash": digest, "bytes": len(data)}

    for path in sorted(tables.glob("*.json")):
        put_table("tables/" + path.name, path.read_bytes())
    logical = "tables/functions.json"
    if logical in manifest["files"]:
        entry = manifest["files"][logical]
        blob = output / "f" / entry["hash"][:2] / (entry["hash"] + ".json")
        functions = json.loads(blob.read_bytes())
        if functions.pop("30", None) is not None:
            put_table(logical, json.dumps(functions, ensure_ascii=False, separators=(",", ":")).encode())
    manifest["version"] = version or output.name
    body = json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode()
    (output / "manifest.web.json").write_bytes(body)
    if report:
        print(json.dumps({"version": manifest["version"], "logicalFiles": len(manifest["files"]), "recoveredOrCorrectedFiles": additions, "manifestHash": hashlib.sha256(body).hexdigest()}))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__.splitlines()[0])
    for name in ("base", "fragment", "tables", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--version", help="manifest version (defaults to the output directory name)")
    parser.add_argument("--preserve-existing", action="store_true", help="only apply overlay files absent from the base")
    args = parser.parse_args()
    build(args.base.resolve(), args.fragment.resolve(), args.tables.resolve(), args.output.resolve(),
          version=args.version, preserve_existing=args.preserve_existing)

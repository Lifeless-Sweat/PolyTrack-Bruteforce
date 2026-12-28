#!/usr/bin/env python3
"""Builds the hosted site (the game + the run improver) from PolyTrack's app.asar.

  python build.py --asar app.asar --out site
"""
import argparse, json, os, shutil, struct, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def extract_asar(asar_path, out_dir):
    f = open(asar_path, "rb")
    _, hsz, _, jlen = struct.unpack("<4I", f.read(16))
    hdr = json.loads(f.read(jlen))
    base = 8 + hsz

    def walk(node, prefix=""):
        for name, v in node.get("files", {}).items():
            if "files" in v:
                yield from walk(v, prefix + name + "/")
            else:
                yield prefix + name, v

    n = 0
    for path, v in walk(hdr):
        if v.get("unpacked") or path.startswith("electron/") or path == "package.json":
            continue
        f.seek(base + int(v["offset"]))
        data = f.read(int(v["size"]))
        out = os.path.join(out_dir, path)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with open(out, "wb") as o:
            o.write(data)
        n += 1
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--asar", default="app.asar")
    ap.add_argument("--out", default="site")
    ap.add_argument("--test-hooks", action="store_true", help="(for testing only) expose a few game classes")
    args = ap.parse_args()

    import hashlib
    if not os.path.exists(args.asar):
        sys.exit(f"ERROR: {args.asar} not found. Put app.asar at the top level of the repo (same folder as build.py).")
    raw = open(args.asar, "rb").read()
    print(f"app.asar: {len(raw)} bytes, sha256 {hashlib.sha256(raw).hexdigest()}")
    print("(the original PolyTrack 0.6.3 app.asar is 16248489 bytes)")
    if raw[:120].lstrip().startswith((b"version https://git-lfs", b"<!DOCTYPE", b"<html", b"{")):
        sys.exit("ERROR: app.asar is not the real game file (it looks like a text/web page). Download it again and upload it as a file.")
    if os.path.exists(args.out):
        shutil.rmtree(args.out)
    os.makedirs(args.out)
    try:
        n = extract_asar(args.asar, args.out)
    except Exception as e:
        sys.exit(f"ERROR: could not open app.asar ({e}). The file is probably damaged or is not an Electron app.asar.")
    print(f"extracted {n} game files")
    for need in ("simulation_worker.bundle.js", "main.bundle.js", "index.html", "polytrack_physics.wasm"):
        if not os.path.exists(os.path.join(args.out, need)) and not os.path.exists(os.path.join(args.out, "lib", need)):
            sys.exit(f"ERROR: {need} is missing inside app.asar, so this is not the PolyTrack game. Found: {sorted(os.listdir(args.out))[:15]}")

    # --- physics worker copy with the improver add-on
    worker = open(os.path.join(args.out, "simulation_worker.bundle.js"), encoding="utf-8").read()
    anchor = "$o.length=0,onmessage=r;"
    if worker.count(anchor) != 1:
        ver = "unknown"
        try:
            import re
            ver = (re.findall(r"Version ([0-9.]+)", open(os.path.join(args.out, "index.html"), encoding="utf-8").read()) or ["unknown"])[0]
        except Exception:
            pass
        sys.exit(f"ERROR: the physics worker in this app.asar does not match PolyTrack 0.6.3 (game version found: {ver}, anchor count: {worker.count(anchor)}). This tool needs the 0.6.3 Windows build's app.asar.")
    patch = open(os.path.join(HERE, "bf_worker_patch.js"), encoding="utf-8").read()
    open(os.path.join(args.out, "bf_worker.js"), "w", encoding="utf-8").write(worker.replace(anchor, patch))

    # --- main bundle: cut the connection to the online leaderboard server
    mp = os.path.join(args.out, "main.bundle.js")
    main_js = open(mp, encoding="utf-8").read()
    hits = main_js.count("vps.kodub.com")
    main_js = main_js.replace("vps.kodub.com", "blocked.invalid")
    if args.test_hooks:
        a = "static fromSaveString(e){const t=w._(e);"
        b = "static createMountainVertices(e){const t=new h,"
        if main_js.count(a) == 1 and main_js.count(b) == 1:
            main_js = main_js.replace(a, "static{window.__Track=this}" + a).replace(b, "static{window.__MV=this}" + b)
        else:
            sys.exit("ERROR: test hook anchors not found")
    open(mp, "w", encoding="utf-8").write(main_js)
    print(f"leaderboard server references blocked: {hits}")

    # --- page script + inject it before the game
    shutil.copy(os.path.join(HERE, "bf-panel.js"), os.path.join(args.out, "bf-panel.js"))
    ip = os.path.join(args.out, "index.html")
    html = open(ip, encoding="utf-8").read()
    tag = '<meta charset="utf-8">'
    if html.count(tag) != 1:
        sys.exit("ERROR: index.html layout not recognised")
    open(ip, "w", encoding="utf-8").write(html.replace(tag, tag + '<script src="bf-panel.js"></script>'))
    print("built ->", args.out)


if __name__ == "__main__":
    main()

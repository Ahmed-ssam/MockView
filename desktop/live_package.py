"""Prepare a live update of the desktop app (see electron/live.js) from the built files.

Run after the web app and the local server are built into <dist>, and before electron-builder:

    python desktop/live_package.py --dist desktop/dist --out desktop/live --platform win32-x64 \\
        --version 1.2.0 --tag v1.2.0 --shell-api 2

1. Writes <dist>/web/.source and <dist>/server/.source: a fingerprint of the source each part was built from. The
   installer carries them too, so the app always knows which version of each part it runs, and a release that
   didn't change the API doesn't make anyone download it again.
2. Packs each part into <out>/live-<part>-<platform>.tar.gz.
3. Writes <out>/live-<platform>.json describing them (size, SHA-512, fingerprint), which installed apps read.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import subprocess
import tarfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# What each part is built from. NEXT_PUBLIC_* settings are compiled into the pages, so they count as source too.
SOURCES = {
    "web": ["frontend", "desktop/package_web.py"],
    "server": ["backend", "desktop/server_main.py", "desktop/mockview.spec"],
}


def fingerprint(part: str) -> str:
    files = subprocess.run(["git", "ls-files", "-s", "--", *SOURCES[part]], cwd=ROOT, check=True,
                           capture_output=True, text=True).stdout
    extra = ""
    if part == "web":
        extra = "\n".join(f"{k}={v}" for k, v in sorted(os.environ.items()) if k.startswith("NEXT_PUBLIC_"))
    else:
        extra = f"python {platform.python_version()}"
    return hashlib.sha256(f"{files}\n{extra}".encode()).hexdigest()


def pack(src: Path, out: Path) -> dict:
    def clean(info: tarfile.TarInfo) -> tarfile.TarInfo:
        info.uid = info.gid = 0
        info.uname = info.gname = ""
        return info

    with tarfile.open(out, "w:gz", compresslevel=6) as tar:
        for child in sorted(src.iterdir()):
            tar.add(child, arcname=child.name, filter=clean)
    digest = hashlib.sha512()
    with out.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return {"file": out.name, "size": out.stat().st_size, "sha512": digest.hexdigest()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dist", type=Path, default=ROOT / "desktop" / "dist")
    ap.add_argument("--out", type=Path, default=ROOT / "desktop" / "live")
    ap.add_argument("--platform", required=True, help="process.platform-process.arch, e.g. win32-x64 or linux-x64")
    ap.add_argument("--version", required=True)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--shell-api", type=int, required=True)
    a = ap.parse_args()

    a.out.mkdir(parents=True, exist_ok=True)
    parts = {}
    for part in ("web", "server"):
        src = a.dist / part
        if not (src / ("server.js" if part == "web" else ".")).exists():
            raise SystemExit(f"{src} is missing; build it first")
        source = fingerprint(part)
        (src / ".source").write_text(source, encoding="utf-8")
        parts[part] = {**pack(src, a.out / f"live-{part}-{a.platform}.tar.gz"), "source": source}
        print(f"{part}: {parts[part]['size'] / 1e6:.1f} MB, source {source[:12]}")

    manifest = {"version": a.version, "tag": a.tag, "shellApi": a.shell_api, "platform": a.platform,
                "built": datetime.now(timezone.utc).isoformat(timespec="seconds"), "parts": parts}
    (a.out / f"live-{a.platform}.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print("wrote", a.out / f"live-{a.platform}.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

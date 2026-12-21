"""Build a reviewable national chart pyramid outside the application tree."""
import argparse
from datetime import date, datetime, timedelta
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

from footprints import SHEETS, xyz

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
STATES = "https://www2.census.gov/geo/tiger/GENZ2025/shp/cb_2025_us_state_5m.zip"
BASE = "https://aeronav.faa.gov/visual/{:%m-%d-%Y}/sectional-files/"


def run(*args):
    subprocess.run([str(a) for a in args], check=True)


def obtain(url, target, offline):
    if target.is_file():
        return
    if offline:
        raise FileNotFoundError(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    print("Fetching", url, flush=True)
    tmp = target.with_suffix(".part")
    run("curl", "-fsSL", "--retry", "2", "--max-time", "300", "--limit-rate", "13M",
        "--proto", "=https", "--proto-redir", "=https", "-o", tmp, url)
    if not zipfile.is_zipfile(tmp):
        raise ValueError(f"Invalid archive from {url}")
    tmp.replace(target)


def extract(archive, start, end, dest):
    # Never unpack any paths supplied in a remote archive.
    with zipfile.ZipFile(archive) as package:
        html, = [k for k in package.namelist() if k.lower().endswith(".htm")]
        source, = [k for k in package.namelist() if k.lower().endswith(".tif")]
        meta = package.read(html).decode(errors="replace")
        for key, target in [("min", start), ("max", end - timedelta(days=1))]:
            match = re.search(r'<meta name="dc\.coverage\.t\.' + key + r'" content="(\d{8})"', meta)
            if not match or datetime.strptime(match[1], "%Y%m%d").date() != target:
                raise ValueError(f"Review dates in {archive}")
        if not 10_000_000 < package.getinfo(source).file_size < 1_000_000_000:
            raise ValueError(f"Unexpected TIFF size in {archive}")
        with package.open(source) as src, dest.open("wb") as out:
            shutil.copyfileobj(src, out, 1024 * 1024)


def compile_program(tmp, name, lib):
    target = tmp / name
    cxx = os.environ.get("CXX", "c++")
    flags = []
    for prefix in ("/opt/homebrew", "/usr/local"):
        if Path(prefix).is_dir():
            flags.extend([f"-I{prefix}/include", f"-L{prefix}/lib"])
    run(cxx, "-std=c++17", "-O3", *flags, HERE / (name + ".cpp"), "-l" + lib, "-o", target)
    return target


def controls(path):
    points = set()
    for release in json.loads((ROOT / "app/cycles.json").read_text()):
        with gzip.open(ROOT / "public/aero" / release["plateCycle"] / "airports.bin", "rt") as src:
            rows = json.load(src)
        if len(rows) != release["facilities"]:
            raise ValueError(f"Check facilities for {release['plateCycle']}")
        points.update(xyz(row["lon"], row["lat"]) for row in rows)
    with path.open("w") as f:
        for x, y in sorted(points):
            print(x, y, file=f)
    print("Checking distinct facility positions at all five levels", len(points), flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("effective", type=date.fromisoformat)
    p.add_argument("work", type=Path, help="Scratch directory for downloads and output")
    p.add_argument("--archives", type=Path, help="Existing directory of official FAA ZIP files")
    p.add_argument("--states", type=Path, help="Existing Census state boundaries ZIP file")
    p.add_argument("--offline", action="store_true", help="Only use cached archives")
    args = p.parse_args()
    work = args.work.resolve()
    if work.is_relative_to(ROOT):
        p.error("Keep source rasters and intermediate files outside the application")
    day = args.effective
    end = day + timedelta(days=56)
    sources = args.archives or work / day.isoformat() / "source"
    states = args.states or work / "states.zip"
    out = work / day.isoformat() / "tiles"
    if out.exists():
        p.error(f"Existing build at {out}. Choose a different work directory.")
    work.mkdir(parents=True, exist_ok=True)
    obtain(STATES, states, args.offline)
    with tempfile.TemporaryDirectory(dir=work) as directory:
        tmp = Path(directory)
        project = compile_program(tmp, "project", "tiff")
        atlas = compile_program(tmp, "atlas", "webp")
        run(sys.executable, HERE / "footprints.py", states, tmp / "cuts.txt")
        controls(tmp / "facilities.txt")
        for name in SHEETS:
            if name == "Lake_of_the_Woods":
                continue
            name_zip = name + ".zip"
            path = sources / name_zip
            obtain(BASE.format(day) + name_zip, path, args.offline)
            tif = tmp / "current.tif"
            extract(path, day, end, tif)
            run(project, tif, tmp / (name + ".map"))
            if name == "Twin_Cities":
                run(project, tif, tmp / "Lake_of_the_Woods.map", "woods")
        run(atlas, tmp, tmp / "cuts.txt", tmp / "tiles", tmp / "facilities.txt")
        out.parent.mkdir(parents=True, exist_ok=True)
        (tmp / "tiles").rename(out)
    print("Review the new tiles before installing", out)
    print("Dates", day, "to", end)


if __name__ == "__main__":
    main()

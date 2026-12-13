"""Prepare the Home Assistant app folder: deploy/home-assistant + the source code it builds from.

    pnpm ha:package                    # -> dist/ha-app/budget
    pnpm ha:package --to <HA addons share>\\budget   # and copy it there, e.g.
                                       # \\\\homeassistant.local\\addons\\budget

Only source is copied: never the database (apps/api/data), statements, node_modules or caches.
Each run gets a new version (date and time), so Home Assistant offers it as an update.
"""

import argparse
import shutil
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = ROOT / "deploy" / "home-assistant"
OUT = ROOT / "dist" / "ha-app" / "budget"
ROOT_FILES = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "pyproject.toml", "uv.lock"]
APPS = ["apps/api", "apps/web"]
SKIP = shutil.ignore_patterns(
    "data",
    "node_modules",
    "dist",
    ".venv",
    "__pycache__",
    ".pytest_cache",
    ".ruff_cache",
    ".turbo",
    "*.db",
    "*.db-*",
    ".env",
    "*.tsbuildinfo",
    "statements",
)


def build(out: Path, version: str) -> None:
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(TEMPLATE, out)
    config = out / "config.yaml"
    config.write_text(config.read_text(encoding="utf-8").replace("{{VERSION}}", version), "utf-8")
    run = out / "run.sh"
    run.write_bytes(run.read_bytes().replace(b"\r\n", b"\n"))
    src = out / "src"
    src.mkdir()
    for name in ROOT_FILES:
        shutil.copy2(ROOT / name, src / name)
    for app in APPS:
        shutil.copytree(ROOT / app, src / app, ignore=SKIP)


def is_ours(folder: Path) -> bool:
    config = folder / "config.yaml"
    return config.is_file() and "slug: budget" in config.read_text(encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument(
        "--to", type=Path, help="also copy the app folder here (the HA addons share)"
    )
    args = parser.parse_args()
    version = datetime.now().strftime("%Y.%m.%d.%H%M")
    build(OUT, version)
    print(f"Built {OUT} (version {version})")
    if args.to:
        target: Path = args.to
        if target.exists():
            if not is_ours(target):
                sys.exit(f"{target} exists and is not the budget app folder; not touching it")
            shutil.rmtree(target)
        shutil.copytree(OUT, target)
        print(f"Copied to {target}. In Home Assistant: Settings → Apps → Бюджет → Rebuild/Update.")


if __name__ == "__main__":
    main()

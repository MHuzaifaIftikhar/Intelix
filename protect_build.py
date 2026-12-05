"""Option B Compiler Helper: PyArmor Time-Bombed Obfuscation or Cython Binary Build.

Usage (optional — run before distributing standalone local builds):
    python protect_build.py --mode pyarmor --days 10
    python protect_build.py --mode cython
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import shutil
import subprocess
import sys

CORE_MODULES = ("security_guard.py", "verifier.py", "gateway_client.py")


def build_pyarmor(days: int) -> None:
    if shutil.which("pyarmor") is None:
        raise SystemExit("PyArmor not installed. Install with: pip install pyarmor")
    expiry = (datetime.now(timezone.utc) + timedelta(days=days)).strftime("%Y-%m-%d")
    dist_dir = Path("dist_protected")
    if dist_dir.exists():
        shutil.rmtree(dist_dir)
    cmd = [
        "pyarmor",
        "gen",
        "-O",
        str(dist_dir),
        "-e",
        expiry,
        *CORE_MODULES,
    ]
    subprocess.run(cmd, check=True)
    print(f"Encrypted modules written to {dist_dir}/ with hard expiration on {expiry}.")


def build_cython() -> None:
    if shutil.which("cythonize") is None:
        raise SystemExit("Cython not installed. Install with: pip install cython setuptools")
    cmd = [sys.executable, "-m", "Cython.Build.Cythonize", "-i", "-3", *CORE_MODULES]
    subprocess.run(cmd, check=True)
    print("Compiled native .pyd/.so binary extensions generated.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build time-locked or native binary modules (Option B)")
    parser.add_argument("--mode", choices=("pyarmor", "cython"), default="pyarmor")
    parser.add_argument("--days", type=int, default=14, help="Days until PyArmor license expires")
    args = parser.parse_args()
    if args.mode == "pyarmor":
        build_pyarmor(args.days)
    else:
        build_cython()


if __name__ == "__main__":
    main()

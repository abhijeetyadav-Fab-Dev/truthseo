#!/usr/bin/env python3
"""
TruthSEO v3.2 — One-Command Local Setup & Launcher (Windows / macOS / Linux)
=============================================================================
Usage:
    python run_local.py                  # Auto-setup + start full app on http://localhost:4000
    python run_local.py --port 5050      # Start on a custom port
    python run_local.py --dev            # Start Vite HMR frontend + Express API concurrently
    python run_local.py --skip-chromium  # Skip Playwright Headless Chromium install (Static HTML mode)
    python run_local.py --test           # Run Vitest unit & regression test suite before starting
"""

import argparse
import os
import platform
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path


def print_banner():
    print("\n" + "=" * 72)
    print("  TruthSEO v3.2 — Website Truth Audit, Line Highlighter & Live Repair")
    print("  Local Launcher (Cross-Platform: Windows · macOS · Linux)")
    print("=" * 72)


def find_project_root() -> Path:
    """Locate the TruthSEO project directory containing package.json."""
    script_dir = Path(__file__).resolve().parent
    candidates = [
        script_dir,
        script_dir / "truthseo",
        Path.cwd(),
        Path.cwd() / "truthseo",
    ]
    for candidate in candidates:
        if (candidate / "package.json").is_file() and (candidate / "server" / "index.js").is_file():
            return candidate

    print("\n[!] Could not find `package.json` and `server/index.js` next to `run_local.py`.")
    print("    Make sure you extracted `TruthSEO-Local-Project-v3.2.zip` and placed `run_local.py` inside the project folder.")
    sys.exit(1)


def get_bin(cmd_name: str) -> str:
    """Resolve executable on Windows (.cmd) and Unix."""
    is_win = platform.system().lower().startswith("win")
    if is_win and not cmd_name.endswith((".exe", ".cmd", ".bat")):
        found = shutil.which(f"{cmd_name}.cmd") or shutil.which(cmd_name)
    else:
        found = shutil.which(cmd_name)
    return found or ""


def check_node_and_npm():
    node_bin = get_bin("node")
    npm_bin = get_bin("npm")
    npx_bin = get_bin("npx")

    if not node_bin or not npm_bin:
        print("\n[ERROR] Node.js (v18+ or v20+) and npm are required to run TruthSEO locally.")
        print("        Download & install Node.js LTS from: https://nodejs.org/")
        sys.exit(1)

    node_ver = subprocess.check_output([node_bin, "--version"], text=True).strip()
    npm_ver = subprocess.check_output([npm_bin, "--version"], text=True).strip()
    print(f"[✓] Detected Node.js {node_ver} & npm v{npm_ver}")
    return node_bin, npm_bin, npx_bin


def run_step(cmd, cwd: Path, label: str, env=None, allow_fail=False):
    print(f"\n[→] {label}...")
    result = subprocess.run(cmd, cwd=str(cwd), env=env)
    if result.returncode != 0:
        if allow_fail:
            print(f"[!] Warning: `{label}` exited with code {result.returncode} (continuing safely).")
            return False
        print(f"[ERROR] Step failed: {label} (exit code {result.returncode})")
        sys.exit(result.returncode)
    print(f"[✓] {label} completed.")
    return True


def is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def wait_for_server(url: str, timeout_sec: int = 25) -> bool:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status < 500:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def ensure_chromium_installed(npx_bin: str, project_dir: Path):
    """Check if Playwright Chromium is already installed; if not, install it."""
    check_js = (
        "import('playwright').then(async ({chromium}) => {"
        "  const fs = await import('fs');"
        "  const p = chromium.executablePath();"
        "  process.exit(p && fs.existsSync(p) ? 0 : 2);"
        "}).catch(() => process.exit(2));"
    )
    node_bin = get_bin("node")
    chk = subprocess.run([node_bin, "--input-type=module", "-e", check_js], cwd=str(project_dir))
    if chk.returncode == 0:
        print("[✓] Playwright Headless Chromium is already installed (CWV, Contrast & Tap-Targets ready).")
        return

    if npx_bin:
        run_step(
            [npx_bin, "playwright", "install", "chromium"],
            cwd=project_dir,
            label="Installing Playwright Headless Chromium browser (one-time download for CWV & Contrast checks)",
            allow_fail=True,
        )


def main():
    parser = argparse.ArgumentParser(description="Start TruthSEO v3.2 locally with automatic setup.")
    parser.add_argument("--port", type=int, default=4000, help="Local HTTP port (default: 4000)")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open browser tab")
    parser.add_argument("--skip-chromium", action="store_true", help="Skip Playwright Chromium download")
    parser.add_argument("--rebuild", action="store_true", help="Force rebuild of React production bundle")
    parser.add_argument("--test", action="store_true", help="Run Vitest unit tests before launching")
    parser.add_argument("--dev", action="store_true", help="Run in full-stack hot-reload dev mode (npm run dev)")
    args = parser.parse_args()

    print_banner()
    project_dir = find_project_root()
    print(f"[✓] Project Directory : {project_dir}")

    node_bin, npm_bin, npx_bin = check_node_and_npm()

    # 1. Ensure local data/ and reports/ directories exist
    data_dir = project_dir / "data"
    reports_dir = project_dir / "reports"
    data_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)

    # 2. Install npm packages if node_modules is missing
    if not (project_dir / "node_modules").is_dir():
        run_step([npm_bin, "install"], cwd=project_dir, label="Installing project dependencies (`npm install`)")
    else:
        print("[✓] Dependencies (`node_modules`) already installed.")

    # 3. Ensure Playwright Chromium is installed for Lab LCP/CLS & WCAG Contrast telemetry
    if not args.skip_chromium:
        ensure_chromium_installed(npx_bin, project_dir)

    # 4. Optional unit test run
    if args.test:
        run_step([npm_bin, "test"], cwd=project_dir, label="Running Vitest security & rule-engine test suite")

    # 5. Build frontend production bundle if dist/index.html is missing or --rebuild requested
    dist_index = project_dir / "dist" / "index.html"
    if args.rebuild or (not args.dev and not dist_index.is_file()):
        run_step([npm_bin, "run", "build"], cwd=project_dir, label="Building React + Tailwind production UI (`dist/`)")
    elif not args.dev:
        print("[✓] Production UI bundle (`dist/index.html`) ready.")

    # 6. Check if chosen port is free (auto-increment if busy)
    port = args.port
    while is_port_in_use(port):
        print(f"[!] Port {port} is already in use on 127.0.0.1 — switching to port {port + 1}...")
        port += 1

    env = os.environ.copy()
    env["PORT"] = str(port)
    env["TRUTHSEO_REPORTS_DIR"] = str(reports_dir)

    if args.dev:
        url = "http://localhost:5173"
        cmd = [npm_bin, "run", "dev"]
        print(f"\n[🚀] Starting TruthSEO in Development Hot-Reload Mode -> {url}")
    else:
        env["NODE_ENV"] = "production"
        url = f"http://localhost:{port}"
        cmd = [node_bin, "server/index.js"]
        print(f"\n[🚀] Starting TruthSEO Local Server -> {url}")
        print(f"    • SQLite Database : {data_dir / 'truthseo.db'}")
        print(f"    • Saved Exports   : {reports_dir}")
        print("    • Press Ctrl+C at any time to stop the server.\n")

    proc = subprocess.Popen(cmd, cwd=str(project_dir), env=env)

    try:
        ready = wait_for_server(f"http://127.0.0.1:{port}/api/audits" if not args.dev else url, timeout_sec=15)
        if ready:
            print(f"[✓] TruthSEO is LIVE at: {url}")
            if not args.no_browser:
                print(f"[→] Opening {url} in your default web browser...")
                webbrowser.open(url)
        proc.wait()
    except KeyboardInterrupt:
        print("\n[⏹] Shutting down TruthSEO local server...")
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        print("[✓] Stopped cleanly.")


if __name__ == "__main__":
    main()

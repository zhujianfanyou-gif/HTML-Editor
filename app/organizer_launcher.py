"""Single local launcher and version-aware service reuse."""

import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import Request, urlopen
import webbrowser

APP_DIR = Path(__file__).resolve().parent
ROOT = APP_DIR.parent
DATA_DIR = ROOT / "data"
PORT = 18765
URL = f"http://127.0.0.1:{PORT}"
STATE = DATA_DIR / ".organizer-service.json"


def service_version():
    digest = hashlib.sha256()
    for path in sorted(APP_DIR.glob("*")):
        if path.is_file() and path.suffix in {".py", ".html", ".js"}:
            digest.update(path.name.encode("utf-8"))
            digest.update(str(path.stat().st_mtime_ns).encode("ascii"))
            digest.update(str(path.stat().st_size).encode("ascii"))
    for subdir in (APP_DIR / "modules", APP_DIR / "vendor" / "edithere"):
        if subdir.is_dir():
            for path in sorted(subdir.rglob("*")):
                if path.is_file() and path.suffix in {".html", ".js", ".css"}:
                    digest.update(path.relative_to(APP_DIR).as_posix().encode("utf-8"))
                    digest.update(str(path.stat().st_mtime_ns).encode("ascii"))
                    digest.update(str(path.stat().st_size).encode("ascii"))
    app_cfg = DATA_DIR / ".organizer-app.json"
    if app_cfg.is_file():
        digest.update(app_cfg.read_bytes())
    return digest.hexdigest()


def running_service():
    try:
        with urlopen(URL + "/organizer-status", timeout=3) as response:
            return json.load(response)
    except (OSError, URLError, ValueError):
        return None


def launch(pick=False):
    version = service_version()
    current = running_service()
    if current and current.get("root") != str(ROOT):
        raise RuntimeError("Port 18765 is occupied by another organizer installation.")
    if current and current.get("version") != version:
        saved = json.loads(STATE.read_text(encoding="utf-8"))
        if saved.get("pid") != current.get("pid") or saved.get("root") != str(ROOT):
            raise RuntimeError("Cannot verify the previous service. Close it before starting.")
        request = Request(URL + "/organizer-stop", data=b"", method="POST",
                          headers={"X-Organizer-Token": saved["token"]})
        with urlopen(request, timeout=3) as response:
            response.read()
        for _ in range(100):
            if running_service() is None:
                break
            time.sleep(.1)
        else:
            raise RuntimeError("The previous service did not stop.")
        current = None
    if not current:
        token = secrets.token_urlsafe(32)
        environment = dict(os.environ, ORGANIZER_CONTROL_TOKEN=token)
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        log_path = DATA_DIR / ".organizer-service.log"
        with log_path.open("ab") as log:
            process = subprocess.Popen(
                [sys.executable, "-E", "-s", str(APP_DIR / "pptx_export.py"), "--fixed-service", "--no-browser"],
                cwd=APP_DIR, env=environment, stdout=log, stderr=log, creationflags=flags,
            )
        for _ in range(150):
            current = running_service()
            if current and current.get("instance") == hashlib.sha256(token.encode()).hexdigest():
                break
            if process.poll() is not None:
                raise RuntimeError(f"Service startup failed. See {log_path}")
            time.sleep(.1)
        else:
            raise RuntimeError(f"Service startup timed out. See {log_path}")
        STATE.write_text(json.dumps({"pid": current["pid"], "token": token, "root": str(ROOT)}), encoding="utf-8")
    webbrowser.open(URL + ("/launcher" if pick else "/"))


if __name__ == "__main__":
    pick = "--pick" in sys.argv[1:]
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        ctypes.windll.kernel32.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
        ctypes.windll.kernel32.CreateMutexW.restype = wintypes.HANDLE
        ctypes.windll.kernel32.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        ctypes.windll.kernel32.ReleaseMutex.argtypes = (wintypes.HANDLE,)
        ctypes.windll.kernel32.CloseHandle.argtypes = (wintypes.HANDLE,)
        mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\HTMLPageOrganizerLauncher18765")
        acquired = ctypes.windll.kernel32.WaitForSingleObject(mutex, 30000)
        if acquired not in (0, 128):
            sys.exit(1)
    try:
        launch(pick=pick)
    except Exception as error:
        if os.name == "nt":
            ctypes.windll.user32.MessageBoxW(None, str(error), "HTML Organizer", 0x10)
        else:
            raise
    finally:
        if os.name == "nt":
            ctypes.windll.kernel32.ReleaseMutex(mutex)
            ctypes.windll.kernel32.CloseHandle(mutex)

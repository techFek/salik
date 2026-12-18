"""Salik Scan Lab server: http://127.0.0.1:8777

Gives salik_scan_lab.html (opened from Salik Studio) a local API to:
  - check installed packages / GPU / trained model status
  - run a scan on a YouTube URL or local video file with live log output
  - run `train` on reviewed labels
  - list and review existing scans (including ✓ / x verdicts and Salik filter export)
  - look up scenes you already know about inside a scan (hints.py)
"""
import json
import mimetypes
import shutil
import subprocess
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent.parent
SCANS_DIR = ROOT / "scans"
MODEL_FILE = ROOT / "model" / "heads.joblib"
SCAN_SCRIPT = ROOT / "salik_scan.py"


def _check_module(name):
    try:
        __import__(name)
        return True
    except Exception:
        return False


def _env_status():
    cuda = False
    try:
        import torch
        cuda = bool(torch.cuda.is_available())
    except Exception:
        pass
    scans = []
    if SCANS_DIR.exists():
        for f in sorted(SCANS_DIR.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
            if not f.is_dir() or not (f / "scenes.json").exists():
                continue
            try:
                scenes = json.loads((f / "scenes.json").read_text(encoding="utf-8"))
                labels = json.loads((f / "labels.json").read_text(encoding="utf-8")) if (f / "labels.json").exists() else {}
                info = json.loads((f / "info.json").read_text(encoding="utf-8")) if (f / "info.json").exists() else {}
                yes_n = sum(1 for v in labels.values() if v.get("verdict") == "yes")
                no_n = sum(1 for v in labels.values() if v.get("verdict") == "no")
                scans.append({
                    "name": f.name,
                    "title": info.get("title") or f.name,
                    "scenes": len(scenes),
                    "reviewed": len(labels),
                    "yes": yes_n,
                    "no": no_n,
                })
            except Exception:
                pass
    return {
        "ok": True,
        "python": sys.version.split()[0],
        "cuda": cuda,
        "ffmpeg": bool(shutil.which("ffmpeg")),
        "yt_dlp": bool(shutil.which("yt-dlp")) or _check_module("yt_dlp"),
        "packages": {
            "torch": _check_module("torch"),
            "transformers": _check_module("transformers"),
            "faster_whisper": _check_module("faster_whisper"),
            "google_genai": _check_module("google.genai"),
            "sklearn": _check_module("sklearn"),
        },
        "trained_model": MODEL_FILE.exists(),
        "scans": scans,
    }


class _JobState:
    def __init__(self):
        self.lock = threading.Lock()
        self.running = False
        self.cmd = []
        self.kind = ""
        self.lines = []
        self.exit_code = None
        self.started_at = None
        self.ended_at = None
        self.proc = None

    def snapshot(self):
        with self.lock:
            return {
                "running": self.running,
                "kind": self.kind,
                "cmd": " ".join(self.cmd),
                "lines": self.lines[-200:],
                "exit_code": self.exit_code,
                "started_at": self.started_at,
                "ended_at": self.ended_at,
            }

    def start(self, kind, args):
        with self.lock:
            if self.running:
                return False, "Another job is already running."
            self.running = True
            self.kind = kind
            self.cmd = [sys.executable, str(SCAN_SCRIPT), *args]
            self.lines = ["$ " + " ".join(self.cmd)]
            self.exit_code = None
            self.started_at = time.time()
            self.ended_at = None

        def worker():
            try:
                p = subprocess.Popen(
                    self.cmd,
                    cwd=str(ROOT),
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                )
                with self.lock:
                    self.proc = p
                for line in p.stdout:
                    with self.lock:
                        self.lines.append(line.rstrip("\r\n"))
                code = p.wait()
                with self.lock:
                    self.exit_code = code
                    self.running = False
                    self.ended_at = time.time()
                    self.proc = None
            except Exception as e:
                with self.lock:
                    self.lines.append(f"ERROR: {e}")
                    self.exit_code = 1
                    self.running = False
                    self.ended_at = time.time()
                    self.proc = None

        threading.Thread(target=worker, daemon=True).start()
        return True, "started"

    def stop(self):
        with self.lock:
            if self.proc and self.running:
                try:
                    self.proc.terminate()
                except Exception:
                    pass
                self.lines.append("[Stopped by user]")
                return True
        return False


def serve_lab(port=8777):
    from .categories import ALL_LABELS
    from .review import salik_filters

    job = _JobState()

    class H(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _cors(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def do_OPTIONS(self):
            self.send_response(204)
            self._cors()
            self.end_headers()

        def _json(self, obj, code=200):
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self._cors()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _scan_dir(self, name):
            safe = Path(unquote(name)).name
            d = (SCANS_DIR / safe).resolve()
            if not d.exists() or d.parent != SCANS_DIR.resolve():
                return None
            return d

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path == "/api/status":
                return self._json(_env_status())
            if path == "/api/job":
                return self._json(job.snapshot())
            if path.startswith("/api/scan/"):
                parts = path[len("/api/scan/"):].split("/", 1)
                d = self._scan_dir(parts[0])
                if not d:
                    return self._json({"error": "scan not found"}, 404)
                sub = parts[1] if len(parts) > 1 else ""
                if not sub:
                    read = lambda n, df: json.loads((d / n).read_text(encoding="utf-8")) if (d / n).exists() else df
                    return self._json({
                        "name": d.name,
                        "info": read("info.json", {}),
                        "scenes": read("scenes.json", []),
                        "labels": read("labels.json", {}),
                        "names": ALL_LABELS,
                    })
                if sub == "hints":
                    from . import hints as H_
                    found = H_.read(d, "hints.json", [])
                    return self._json({"hints": found, "report": H_.report(found)})
                if sub == "filters":
                    scenes = json.loads((d / "scenes.json").read_text(encoding="utf-8"))
                    labels = json.loads((d / "labels.json").read_text(encoding="utf-8")) if (d / "labels.json").exists() else {}
                    return self._json(salik_filters(scenes, labels))
                asset = (d / unquote(sub)).resolve()
                if not asset.exists() or not str(asset).startswith(str(d)):
                    return self.send_error(404)
                data = asset.read_bytes()
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", mimetypes.guess_type(asset.name)[0] or "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            return self._json({"error": "not found"}, 404)

        def do_POST(self):
            path = self.path.split("?", 1)[0]
            length = int(self.headers.get("Content-Length", 0))
            body = json.loads(self.rfile.read(length) or b"{}") if length else {}
            if path == "/api/run-scan":
                src = str(body.get("source") or "").strip()
                if not src:
                    return self._json({"error": "source is required"}, 400)
                args = ["scan", src, "--no-review"]
                if body.get("every"):
                    args += ["--every", str(body["every"])]
                if body.get("threshold"):
                    args += ["--threshold", str(body["threshold"])]
                if body.get("whisper"):
                    args += ["--whisper", str(body["whisper"])]
                if body.get("lang"):
                    args += ["--lang", str(body["lang"])]
                if body.get("no_speech"):
                    args.append("--no-speech")
                if body.get("whisper_anyway"):
                    args.append("--whisper-anyway")
                if body.get("ai") == "gemini":
                    args += ["--ai", "gemini"]
                    if body.get("ai_only"):
                        args.append("--ai-only")
                for w in body.get("words") or []:
                    w = str(w).strip()
                    if w:
                        args += ["--word", w]
                ok, msg = job.start("scan", args)
                return self._json({"ok": ok, "message": msg}, 200 if ok else 409)
            if path == "/api/train":
                ok, msg = job.start("train", ["train"])
                return self._json({"ok": ok, "message": msg}, 200 if ok else 409)
            if path == "/api/stop":
                return self._json({"ok": job.stop()})
            if path.startswith("/api/scan/") and path.endswith("/label"):
                name = path[len("/api/scan/"):-len("/label")]
                d = self._scan_dir(name)
                if not d:
                    return self._json({"error": "scan not found"}, 404)
                lf = d / "labels.json"
                labels = json.loads(lf.read_text(encoding="utf-8")) if lf.exists() else {}
                sid = str(body.get("id"))
                entry = {k: body[k] for k in ("verdict", "category", "note") if body.get(k)}
                if entry:
                    labels[sid] = entry
                else:
                    labels.pop(sid, None)
                lf.write_text(json.dumps(labels, ensure_ascii=False, indent=2), encoding="utf-8")
                return self._json({"ok": True, "labels": labels})
            if path.startswith("/api/scan/") and path.endswith("/hints"):
                from . import hints as H_
                d = self._scan_dir(path[len("/api/scan/"):-len("/hints")])
                if not d:
                    return self._json({"error": "scan not found"}, 404)
                try:
                    if body.get("action"):
                        found = H_.update(d, body.get("id"), body["action"], t=body.get("t"), category=body.get("category"))
                    else:
                        new = (H_.parse_mcf(str(body["mcf"]), float(body.get("offset") or 0)) if body.get("mcf")
                               else H_.parse_notes(str(body.get("notes") or ""), str(body.get("category") or "")))
                        if not new:
                            return self._json({"error": "no hints in that text"}, 400)
                        found = H_.add(d, new)
                    return self._json({"hints": found, "report": H_.report(found)})
                except (KeyError, ValueError) as e:
                    return self._json({"error": str(e).strip("'")}, 400)
                except ImportError as e:
                    return self._json({"error": f"missing package: {e.name}. Run install-windows.bat again."}, 500)
                except Exception as e:  # model download, broken file: say it in the page instead of dropping the connection
                    return self._json({"error": f"{type(e).__name__}: {e}"}, 500)
            return self._json({"error": "not found"}, 404)

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    print(f"Salik Scan Lab API running on http://127.0.0.1:{port} (Ctrl+C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()

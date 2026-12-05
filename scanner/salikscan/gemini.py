"""Optional cloud pass: a video-understanding model (Gemini) watches the video and lists the scenes, each with a
severity (mild / moderate / severe), a neutral reason and a short family-safe summary of what happens and what is said
in it, so the viewer doesn't lose the story when the scene is skipped.

OFF by default. It UPLOADS the video (a small 360p copy, in ~30-minute parts) to Google; each part is deleted from
Google's servers right after it is analysed. Needs:  pip install google-genai   and   GEMINI_API_KEY  in the environment.
"""
import json
import os
import subprocess
import time
from pathlib import Path

from .media import need

KEYS = ["sexual", "violence", "gore", "substance", "language", "speech_sexual", "speech_substance"]
SEVERITIES = ["mild", "moderate", "severe"]

PROMPT = """You are a content reviewer for a family-viewing tool. Watch this video clip (picture AND audio) and list every
interval a conservative family would want to skip, mute or blur. Be thorough: brief moments count too.

Categories (use exactly these keys):
- sexual: nudity, sex, sexual or suggestive behaviour, revealing clothing, passionate or romantic kissing
- violence: fighting, shooting, stabbing, beatings, explosions hurting people
- gore: blood, wounds, dead bodies, disgusting or very frightening images
- substance: smoking, alcohol, drugs on screen
- language: swearing, insults, blasphemy in the dialogue
- speech_sexual: sexual talk or innuendo in the dialogue (nothing sexual on screen)
- speech_substance: talk about drugs or alcohol (nothing on screen)

For each interval give:
- start, end: times RELATIVE TO THIS CLIP as MM:SS or HH:MM:SS, covering the whole moment
- category: one key above
- severity: mild | moderate | severe
- reason: a short neutral label in Arabic (Egyptian is fine), with NO explicit detail, e.g. "قبلة", "مشهد حميمي", "شتيمة"
- summary: 1-2 sentences in Arabic, family-safe, saying what happens for the STORY in that interval and any important
  dialogue, so a viewer who skips it can still follow the plot. No explicit description.

Merge moments of the same category that are less than 3 seconds apart. If nothing qualifies, return an empty list."""

SCHEMA = {
    "type": "ARRAY",
    "items": {
        "type": "OBJECT",
        "properties": {
            "start": {"type": "STRING"},
            "end": {"type": "STRING"},
            "category": {"type": "STRING", "enum": KEYS},
            "severity": {"type": "STRING", "enum": SEVERITIES},
            "reason": {"type": "STRING"},
            "summary": {"type": "STRING"},
        },
        "required": ["start", "end", "category", "severity", "reason", "summary"],
    },
}


def seconds(t):
    """'1:02:03' / '02:03' / '123' / '2:03.5' -> seconds."""
    parts = [float(p) for p in str(t).strip().replace(",", ".").split(":") if p != ""]
    s = 0.0
    for p in parts:
        s = s * 60 + p
    return s


def make_parts(video, out_dir: Path, duration, part=1800):
    """Small 360p copies, `part` seconds each: cheaper to upload and analyse; Gemini samples ~1 frame/s anyway."""
    need("ffmpeg")
    out_dir.mkdir(parents=True, exist_ok=True)
    parts, start = [], 0.0
    while start < max(duration, 1):
        p = out_dir / f"part_{len(parts):02d}.mp4"
        print(f"✂  preparing part {len(parts) + 1} for Gemini…", flush=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", str(part), "-i", str(video),
                        "-vf", "scale=-2:360,fps=2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "32",
                        "-c:a", "aac", "-b:a", "48k", "-ac", "1", str(p)], check=True)
        parts.append((p, start))
        start += part
    return parts


def analyse(video, duration, work_dir: Path, model="gemini-2.5-flash", part=1800):
    """Returns scenes (absolute seconds) with source='ai'. Raises SystemExit with a clear message if not set up."""
    try:
        from google import genai
        from google.genai import types
    except ImportError:
        raise SystemExit("Gemini pass needs:  pip install google-genai")
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key:
        raise SystemExit("Set GEMINI_API_KEY first (free key from https://aistudio.google.com/apikey).")
    client = genai.Client(api_key=key)
    config = types.GenerateContentConfig(
        response_mime_type="application/json", response_schema=SCHEMA, temperature=0.2,
        media_resolution=types.MediaResolution.MEDIA_RESOLUTION_LOW,
        safety_settings=[types.SafetySetting(category=c, threshold=types.HarmBlockThreshold.BLOCK_NONE) for c in (
            types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
            types.HarmCategory.HARM_CATEGORY_HARASSMENT, types.HarmCategory.HARM_CATEGORY_HATE_SPEECH)])

    scenes, raw = [], []
    parts = make_parts(video, work_dir, duration, part)
    for n, (path, offset) in enumerate(parts, 1):
        print(f"☁  Gemini: part {n}/{len(parts)} (uploading + analysing)…", flush=True)
        items = None
        for attempt in range(3):
            up = None
            try:
                up = client.files.upload(file=str(path))
                while up.state and up.state.name == "PROCESSING":
                    time.sleep(3)
                    up = client.files.get(name=up.name)
                if up.state and up.state.name == "FAILED":
                    raise RuntimeError("Gemini couldn't process the video part")
                r = client.models.generate_content(model=model, contents=[up, PROMPT], config=config)
                if not r.text:
                    raise RuntimeError(f"empty answer ({getattr(r, 'prompt_feedback', None)})")
                items = json.loads(r.text)
                break
            except Exception as e:  # network, quota, blocked answer…
                print(f"⚠  part {n}, try {attempt + 1}: {e}", flush=True)
                time.sleep(5 * (attempt + 1))
            finally:
                if up is not None:
                    try:
                        client.files.delete(name=up.name)
                    except Exception:
                        pass
        path.unlink(missing_ok=True)
        if items is None:
            print(f"⚠  part {n} skipped: check it by hand ({offset / 60:.0f}–{(offset + part) / 60:.0f} min).", flush=True)
            continue
        raw.append({"offset": offset, "items": items})
        for it in items:
            try:
                a, b = seconds(it["start"]) + offset, seconds(it["end"]) + offset
            except (KeyError, ValueError):
                continue
            if it.get("category") not in KEYS:
                continue
            a, b = max(0.0, min(a, b) - 1), min(max(a, b) + 1, duration or max(a, b) + 1)  # ~1 s slack: 1 frame/s sampling
            scenes.append({"source": "ai", "category": it["category"], "start": round(a, 2), "end": round(b, 2),
                           "severity": it.get("severity") if it.get("severity") in SEVERITIES else "moderate",
                           "reason": (it.get("reason") or "").strip(), "summary": (it.get("summary") or "").strip()})
    try:
        work_dir.rmdir()
    except OSError:
        pass
    return scenes, {"model": model, "parts": raw}

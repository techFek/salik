"""Hints: scenes you already know about ("a man smokes in the bar, around 0:45:10"), looked up inside a finished scan.

Where hints come from:
  - notes you write yourself, in Arabic or English, after reading a parents' guide page;
  - a MovieContentFilter .mcf file you downloaded (it has times).
Nothing here reads a website: IMDb forbids it, Common Sense Media gives its data to partners only, and Does the Dog Die
does not allow its data to be used to test a model. Hints stay in the scan's folder and are never exported.

The search compares the note with the CLIP embedding of every frame. It ranks frames, it cannot tell that a scene is
NOT in the film: a note about something absent still gets candidates. So every result is a candidate until you confirm it.
"""
import json
import re
import threading
from pathlib import Path

import numpy as np

from .categories import ALL_LABELS, CATEGORIES

TEXT_MODEL = "sentence-transformers/clip-ViT-B-32-multilingual-v1"  # same space as visual.CLIP_MODEL, and reads Arabic
SPEECH = {"language", "speech_sexual", "speech_substance"}
LOCK = threading.RLock()

# First match wins: a kiss in a bar is a kiss. English stems match the start of a word; Arabic ones a whole word or, from
# four letters on, its start (after و ف ب ل ال), so "دم" is not found inside "يستخدم".
KEYWORDS = [
    ("language", ["لفظ", "ألفاظ", "الفاظ", "شتيمة", "شتايم", "سب", "profan", "swear", "curse", "slur", "f-word", "language"]),
    ("sexual", ["بوس", "بوسة", "يبوس", "بيبوس", "بيبوسوا", "قبلة", "تقبيل", "جنس", "جنسي", "جنسية", "عري", "عريان", "عارية", "ملابس داخلية", "مايوه", "بكيني", "إيحاء", "ايحاء", "sex", "nud", "naked",
                "kiss", "bikini", "underwear", "lingerie", "topless", "make out", "undress"]),
    ("gore", ["دم", "دماء", "جثة", "مقزز", "مقرف", "ترجيع", "بيرجع", "قيء", "أشلاء", "blood", "gore", "gory", "corpse", "dead body", "vomit", "wound", "sever"]),
    ("substance", ["سيجارة", "سجاير", "سجائر", "سيجار", "تدخين", "يدخن", "بيدخن", "بتدخن", "خمر", "خمرة", "بيرة", "سكران", "مخدرات", "حشيش", "كحول", "قمار",
                   "smok", "cigar", "alcohol", "drunk", "drink", "beer", "wine", "whisk", "drug", "cocaine", "weed", "heroin"]),
    ("violence", ["ضرب", "يضرب", "بيضرب", "بيضربوا", "قتل", "يقتل", "بيقتل", "طعن", "بيطعن", "مسدس", "بندقية", "قناص", "سلاح", "هجوم", "يهاجم", "بيهاجم", "انفجار", "خناق", "عنف", "تعذيب", "خنق", "fight", "shoot", "shot", "gun",
                  "kill", "stab", "punch", "explo", "attack", "sniper", "rifle", "tortur", "strangl", "violen", "beat"]),
]
HEADINGS = {"sexual": ["sex & nudity", "sex and nudity", "nudity", "مشاهد حساسة", "المشاهد الحساسة", "جنس"],
            "violence": ["violence", "violence & gore", "عنف", "العنف"], "gore": ["gore", "دموي", "مقزز"],
            "language": ["profanity", "language", "ألفاظ", "الألفاظ", "الفاظ"],
            "substance": ["alcohol, drugs & smoking", "drinking, drugs & smoking", "drugs", "substance", "مفاسد", "تعاطي"]}
# Same groups as importer/importer.js; the categories Salik has no group for (fear, gambling...) are left out.
MCF = {name: cat for cat, names in {
    "sexual": "sex adultery analSex coitus kissing masturbation objectification oralSex premaritalSex promiscuity "
              "prostitution nudity bareButtocks exposedGenitalia fullNudity toplessness",
    "violence": "violence choking crueltyToAnimals culturalViolence desecration emotionalViolence kicking massacre "
                "murder punching rape slapping slavery stabbing torture warfare weapons",
    "language": "language blasphemy nameCalling swearing vulgarity",
    "substance": "drugs alcohol antipsychotics cigarettes depressants hallucinogens stimulants",
    "gore": "hemophobia emetophobia",
}.items() for name in names.split()}
CLOCK = re.compile(r"(?<!\d)(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)(?!\d)")
MINUTE = re.compile(r"(?:(?:الدقيقة|دقيقة|minute|min)\s*(\d{1,3}))|(?:(\d{1,3})\s*(?:دقيقة|min(?:ute)?s?\b))", re.I)
DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")


def _mentions(word, text, tokens):
    if word.isascii():
        return re.search(r"\b" + re.escape(word), text) is not None
    if " " in word:
        return word in text
    return any(v == word or (len(word) >= 4 and v.startswith(word)) for tok in tokens for v in (tok, re.sub(r"^[وفبل]?(?:ال)?", "", tok)))


def guess_category(text):
    text = text.lower()
    tokens = re.findall(r"[\u0621-\u064a]+", text)
    for cat, words in KEYWORDS:
        if any(_mentions(w, text, tokens) for w in words):
            return cat
    return ""


def parse_notes(text, category=""):
    """One hint per line. A line that is only a heading ("Violence:") sets the category of the lines after it."""
    out, current = [], category
    for raw in text.splitlines():
        line = raw.translate(DIGITS).strip().lstrip("-*•· ").strip()
        if not line:
            continue
        head = line.rstrip(": ").lower()
        found = next((c for c, names in HEADINGS.items() if head in names), None)
        if found:
            current = found if not category else category
            continue
        hint = {"text": line[:300], "source": "note"}
        m = CLOCK.search(line)
        n = None if m else MINUTE.search(line)
        if m:
            hint["time"] = int(m[1] or 0) * 3600 + int(m[2]) * 60 + int(m[3])
            hint["within"] = 20
        elif n:
            hint["time"] = int(n[1] or n[2]) * 60 + 30
            hint["within"] = 60
        # the words to look for, without the time
        hint["query"] = re.sub(r"\s{2,}", " ", MINUTE.sub(" ", CLOCK.sub(" ", line))).strip(" ,،-–:()") or line
        hint["category"] = current or guess_category(line)
        out.append(hint)
    return out


def _clock(s):
    h, m, sec = s.split(":")
    return int(h) * 3600 + int(m) * 60 + float(sec)


def parse_mcf(text, offset=0.0):
    """A MovieContentFilter file: WebVTT cues whose lines are category=severity=channel."""
    if not text.lstrip("\ufeff").startswith("WEBVTT"):
        raise ValueError("not a MovieContentFilter (.mcf) file")
    out = []
    for block in re.split(r"\r?\n\s*\r?\n", text):
        m = re.search(r"(\d+:\d\d:\d\d(?:\.\d+)?)\s*-->\s*(\d+:\d\d:\d\d(?:\.\d+)?)", block)
        if not m:
            continue
        a, b = _clock(m[1]) + offset, _clock(m[2]) + offset
        for line in block[m.end():].strip().splitlines():
            name, _, note = line.partition("#")
            key = name.split("=")[0].strip()
            cat = MCF.get(key)
            if cat:
                label = (note.strip() or re.sub(r"(?<=[a-z])(?=[A-Z])", " ", key).lower())[:300]
                out.append({"text": label, "query": re.sub(r"(?<=[a-z])(?=[A-Z])", " ", key).lower(), "category": cat, "source": "mcf", "time": round((a + b) / 2, 2),
                            "within": max(5, (b - a) / 2 + 3), "start": round(max(0, a), 2), "end": round(b, 2)})
    return out


class TextEncoder:
    """The multilingual text half of CLIP, loaded with transformers alone (mean pooling + one dense layer)."""
    _one = None

    @classmethod
    def get(cls):
        with LOCK:
            if cls._one is None:
                cls._one = cls()
            return cls._one

    def __init__(self):
        from huggingface_hub import hf_hub_download
        from safetensors.torch import load_file
        from transformers import AutoModel, AutoTokenizer
        import torch
        self.torch = torch
        self.tok = AutoTokenizer.from_pretrained(TEXT_MODEL)
        self.model = AutoModel.from_pretrained(TEXT_MODEL).eval()
        self.dense = next(iter(load_file(hf_hub_download(TEXT_MODEL, "2_Dense/model.safetensors")).values()))

    def __call__(self, texts):
        x = self.tok(texts, return_tensors="pt", padding=True, truncation=True, max_length=128)
        with self.torch.no_grad():
            h = self.model(**x).last_hidden_state
        mask = x["attention_mask"][..., None].float()
        v = ((h * mask).sum(1) / mask.sum(1)) @ self.dense.T
        return (v / v.norm(dim=-1, keepdim=True)).numpy()


def best_frames(sim, times, time=None, within=20, skip=(), k=4, gap=8.0):
    """The k best moments, at least `gap` seconds apart; only near `time` when the note has one."""
    s = np.array(sim, dtype=float)
    if time is not None:
        s[np.abs(times - time) > within] = -np.inf
    for t in skip:
        s[np.abs(times - t) < gap / 2] = -np.inf
    out = []
    while len(out) < k and len(s):
        i = int(s.argmax())
        if not np.isfinite(s[i]):
            break
        out.append(i)
        s[np.abs(times - times[i]) < gap] = -np.inf
    return out


def spoken(hint, words, k=6):
    """Moments where the quoted words of the note ("...") are said."""
    from .speech import norm
    quoted = re.findall(r"[\"“«']([^\"”»']+)[\"”»']", hint["text"])
    toks = [norm(w["w"]) for w in words]
    out = []
    for q in quoted:
        parts = [norm(p) for p in q.split() if norm(p)]
        for i in range(len(toks) - len(parts) + 1) if parts else []:
            if toks[i:i + len(parts)] == parts:
                out.append({"t": words[i]["start"], "start": words[i]["start"], "end": words[i + len(parts) - 1]["end"],
                            "word": q, "line": words[i].get("line", "")})
    if not quoted and "end" in hint:  # a timed file says when it is spoken: nothing to look for
        return [{"t": hint["start"], "start": hint["start"], "end": hint["end"], "word": hint["text"], "line": ""}]
    if hint.get("time") is not None:
        out = [c for c in out if abs(c["t"] - hint["time"]) <= hint["within"]]
    return out[:k]


def same_kind(a, b):
    """violence and gore are one library category; the spoken kinds are too close to split here."""
    g = lambda c: "violence" if c == "gore" else "speech" if c in SPEECH else c
    return g(a) == g(b)


def read(folder, name, default):
    p = Path(folder) / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


def write(folder, name, data):
    (Path(folder) / name).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def search(folder, hints, encode=None):
    """Adds candidates to each hint. `encode` is replaceable so the tests don't need the model."""
    folder = Path(folder)
    scenes = [s for s in read(folder, "scenes.json", []) if s.get("source") != "hint"]
    words = read(folder, "transcript.json", [])
    frames = sorted((folder / "frames").glob("f_*.jpg"))
    emb = np.load(folder / "embeddings.npy") if (folder / "embeddings.npy").exists() else None
    if emb is not None:
        times = (np.arange(len(emb)) + 0.5) * float(read(folder, "info.json", {}).get("every", 1.0))
    image = lambda t: f"frames/{frames[int(np.abs(times - t).argmin())].name}" if emb is not None and len(frames) else ""
    visual = [h for h in hints if h["category"] not in SPEECH]
    if visual and emb is not None and len(emb):
        # black and fade frames match anything; they are also by far the smallest JPEGs
        size = np.array([f.stat().st_size for f in frames[:len(emb)]] + [np.inf] * max(0, len(emb) - len(frames)))
        blank = size < 0.15 * np.median(size)
        vecs = (encode or TextEncoder.get())([h["query"] for h in visual])
        for h, v in zip(visual, vecs):
            sim = emb @ v
            z = (sim - sim.mean()) / (sim.std() + 1e-9)
            z[blank] = -np.inf
            h["candidates"] = [{"t": round(float(times[i]), 2), "score": round(float(z[i]), 1)}
                               for i in best_frames(z, times, h.get("time"), h.get("within", 20), h.get("rejected", []))]
    for h in hints:
        if h["category"] in SPEECH:
            h["candidates"] = [c for c in spoken(h, words) if c["t"] not in h.get("rejected", [])]
            h["problem"] = "" if h["candidates"] else ("no transcript in this scan" if not words else 'put the exact word in quotes, like "damn"')
        elif emb is None:
            h["candidates"], h["problem"] = [], "this scan has no frame embeddings (made with --ai-only)"
        for c in h.get("candidates", []):
            c["image"] = image(c["t"])
            hit = next((s for s in scenes if s["start"] - 3 <= c["t"] <= s["end"] + 3
                        and h["category"] and same_kind(s["category"], h["category"])), None)
            c["scene"] = hit["id"] if hit else None  # the normal scan had flagged this moment already
    return hints


def add(folder, new, encode=None):
    with LOCK:
        hints = read(folder, "hints.json", [])
        n = max([h["id"] for h in hints], default=0)
        for i, h in enumerate(new, 1):
            h["id"] = n + i
        search(folder, new, encode)
        hints += new
        write(folder, "hints.json", hints)
        return hints


def update(folder, hint_id, action, t=None, category=None, encode=None):
    """confirm: the candidate becomes a confirmed scene. reject: look elsewhere. absent: not in the film. remove / category."""
    with LOCK:
        hints = read(folder, "hints.json", [])
        h = next((x for x in hints if x["id"] == hint_id), None)
        if not h:
            raise KeyError("hint not found")
        if action == "remove":
            hints.remove(h)
        elif action == "absent":
            h["verdict"] = None if h.get("verdict") == "absent" else "absent"
        elif action == "category":
            if category not in ALL_LABELS:
                raise ValueError("unknown category")
            h["category"] = category
            search(folder, [h], encode)
        elif action == "reject":
            h.setdefault("rejected", []).append(t)
            search(folder, [h], encode)
        elif action == "confirm":
            if h["category"] not in ALL_LABELS:
                raise ValueError("choose the hint's category first")
            c = next((c for c in h.get("candidates", []) if c["t"] == t), None)
            if not c:
                raise ValueError("candidate not found")
            h["scene"] = _confirm(folder, h, c)
            h["found_by_scan"] = c.get("scene") is not None
            h["verdict"] = "found"
        else:
            raise ValueError("unknown action")
        write(folder, "hints.json", hints)
        return hints


def _confirm(folder, h, c):
    scenes, labels = read(folder, "scenes.json", []), read(folder, "labels.json", {})
    if c.get("scene") is not None:  # already a scene of the scan: just confirm it
        labels[str(c["scene"])] = {**labels.get(str(c["scene"]), {}), "verdict": "yes", "category": h["category"]}
        write(folder, "labels.json", labels)
        return c["scene"]
    every = float(read(folder, "info.json", {}).get("every", 1.0))
    sid = max([s["id"] for s in scenes], default=0) + 1
    i = int(c["t"] / every)
    start, end = (c["start"], c["end"]) if "end" in c else (h["start"], h["end"]) if "end" in h else (max(0, c["t"] - 2), c["t"] + 2)
    scenes.append({"id": sid, "category": h["category"], "start": round(start, 2), "end": round(end, 2), "source": "hint",
                   "reason": h["text"] if h["source"] == "note" else ALL_LABELS[h["category"]], "image": c["image"],
                   "frames": [i], "strip": [c["image"]] if c["image"] else [], **({"word": c["word"]} if c.get("word") else {})})
    scenes.sort(key=lambda s: (s["start"], s["category"]))
    labels[str(sid)] = {"verdict": "yes"}
    write(folder, "scenes.json", scenes)
    write(folder, "labels.json", labels)
    return sid


def report(hints):
    """How the scan did on the scenes you confirmed through hints."""
    found = [h for h in hints if h.get("verdict") == "found"]
    by = {}
    for h in found:
        r = by.setdefault(h["category"], [0, 0])
        r[1] += 1
        r[0] += bool(h.get("found_by_scan"))
    return {"hints": len(hints), "confirmed": len(found), "caught_by_scan": sum(r[0] for r in by.values()),
            "absent": sum(h.get("verdict") == "absent" for h in hints),
            "by_category": {c: {"caught": a, "of": b} for c, (a, b) in by.items()}}

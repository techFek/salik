"""python -m unittest discover scanner/tests   (needs numpy only: the text model is replaced)"""
import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from salikscan import hints as H  # noqa: E402


class Notes(unittest.TestCase):
    def test_headings_times_and_categories(self):
        hs = H.parse_notes("Violence:\n- Two men fight in a bar 0:12:05\n\nمفاسد:\nراجل بيشرب سيجارة في الدقيقة ٤٥\n")
        self.assertEqual([(h["category"], h.get("time"), h.get("within")) for h in hs], [("violence", 725, 20), ("substance", 2730, 60)])
        self.assertEqual(hs[0]["query"], "Two men fight in a bar")
        self.assertNotIn("45", hs[1]["query"])

    def test_guess(self):
        for text, cat in [("رجل وامرأة بيبوسوا بعض", "sexual"), ("بيستخدم الموبايل قبل النوم", ""), ("دم على الأرض", "gore"), ("والدم في كل حتة", "gore"),
                          ("a man has begun to talk", ""), ("someone is shot", "violence"), ('says "damn" twice, strong language', "language"),
                          ("شخص بيدخن", "substance"), ("انفجار كبير", "violence")]:
            self.assertEqual(H.guess_category(text), cat, text)

    def test_mcf(self):
        hs = H.parse_mcf((ROOT.parent / "tests/fixtures/importer/example.mcf").read_text(encoding="utf-8"), offset=2)
        self.assertEqual([(h["category"], h["text"]) for h in hs], [("violence", "punching"), ("language", "f-word"), ("substance", "drugs"), ("sexual", "Another comment")])
        self.assertEqual((hs[0]["start"], hs[0]["end"]), (12.5, 14.75))
        with self.assertRaises(ValueError):
            H.parse_mcf("hello")


class Scan(unittest.TestCase):
    """60 frames, one a second. Frame 10 looks like [1,0], frame 40 almost; frame 25 is what note B looks for."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.d = Path(self.tmp.name)
        (d / "frames").mkdir()
        for i in range(60):
            (d / "frames" / f"f_{i + 1:06d}.jpg").write_bytes(b"x")
        e = np.zeros((60, 3), np.float32)
        e[:, 2] = 1
        e[10], e[40], e[25] = [1, 0, 0], [.9, 0, .1], [0, 1, 0]
        np.save(d / "embeddings.npy", e)
        H.write(d, "info.json", {"every": 1.0})
        H.write(d, "scenes.json", [{"id": 1, "category": "gore", "start": 9, "end": 12, "source": "visual", "frames": [10]}])
        H.write(d, "labels.json", {})
        H.write(d, "transcript.json", [{"w": "Damn", "start": 5.0, "end": 5.3, "line": "Damn it"}, {"w": "it", "start": 5.3, "end": 5.5, "line": "Damn it"}])
        self.enc = lambda qs: np.array([[1, 0, 0] if "fight" in q else [0, 1, 0] for q in qs], np.float32)

    def tearDown(self):
        self.tmp.cleanup()

    def test_search_confirm_report(self):
        hs = H.add(self.d, H.parse_notes('a fight\na kiss\nlanguage: "damn it"'), self.enc)
        self.assertEqual([c["t"] for c in hs[0]["candidates"][:2]], [10.5, 40.5])
        self.assertEqual(hs[0]["candidates"][0]["scene"], 1)     # violence and gore count as one kind
        self.assertEqual(hs[1]["candidates"][0]["t"], 25.5)
        self.assertIsNone(hs[1]["candidates"][0]["scene"])
        self.assertEqual((hs[2]["candidates"][0]["start"], hs[2]["candidates"][0]["end"]), (5.0, 5.5))
        H.update(self.d, 1, "confirm", 10.5)
        H.update(self.d, 2, "confirm", 25.5)
        out = H.update(self.d, 3, "confirm", 5.0)
        scenes, labels = H.read(self.d, "scenes.json", []), H.read(self.d, "labels.json", {})
        self.assertEqual(len(scenes), 3)                          # the flagged one was confirmed, not doubled
        self.assertEqual(labels["1"], {"verdict": "yes", "category": "violence"})
        new = next(s for s in scenes if s["category"] == "sexual")
        self.assertEqual((new["source"], new["frames"], new["start"], new["end"]), ("hint", [25], 23.5, 27.5))
        r = H.report(out)
        self.assertEqual((r["confirmed"], r["caught_by_scan"]), (3, 1))

    def test_time_window_reject_and_absent(self):
        H.add(self.d, H.parse_notes("a fight 0:40"), self.enc)
        h = H.read(self.d, "hints.json", [])[0]
        self.assertEqual(h["candidates"][0]["t"], 40.5)
        h = H.update(self.d, 1, "reject", 40.5, encode=self.enc)[0]
        self.assertNotIn(40.5, [c["t"] for c in h["candidates"]])
        self.assertEqual(H.update(self.d, 1, "absent")[0]["verdict"], "absent")
        self.assertEqual(H.update(self.d, 1, "remove"), [])
        with self.assertRaises(KeyError):
            H.update(self.d, 9, "absent")


if __name__ == "__main__":
    unittest.main()

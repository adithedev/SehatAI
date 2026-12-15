"""Pure-numpy inference engine (no pickle, no sklearn at runtime). Mirrors web/app.js exactly."""
import json
import re
from pathlib import Path

import numpy as np

WEB = Path(__file__).resolve().parents[1] / "web"
NEG = re.compile(r"\b(no|not|without|never|denies|don'?t have|do not have|dont have|free of)\b(\W+\w+){0,3}\W*$")
DISCLAIMER = "Informational only - not a medical diagnosis. Consult a qualified doctor."
EMERGENCY = "Call 112 (India emergency) or go to the nearest hospital now."
CRISIS = "You are not alone. In India, call Tele-MANAS at 14416 (24x7, free) or 112 right now, and reach out to someone you trust."


def clean(name):
    return name[:1].upper() + name[1:]


class SehatEngine:
    def __init__(self, model_path=WEB / "model.json", kb_path=WEB / "knowledge.json"):
        m = json.load(open(model_path))
        kb = json.load(open(kb_path))
        self.meta, self.classes, self.vocab = m["meta"], m["classes"], m["symptoms"]
        self.W, self.b = np.array(m["weights"]), np.array(m["bias"])
        self.T = m["meta"]["temperature"]
        self.mask = np.zeros(len(self.classes), bool)
        self.mask[m["suppressed"]] = True
        self.idx = {s: i for i, s in enumerate(self.vocab)}
        self.kb, self.mild = kb, set(kb["mild_set"])
        phrases = {s: [s] for s in self.vocab if s}
        phrases.update(kb["aliases"])  # aliases override identical raw terms
        self.phrases = sorted(phrases.items(), key=lambda kv: -len(kv[0]))
        self.flags = [(re.compile(f["pattern"]), f) for f in kb["red_flags"]]

    # ---------- NLP: symptom extraction with negation + overlap masking ----------
    def extract(self, text):
        t = " " + re.sub(r"\s+", " ", text.lower().replace("\u2019", "'")) + " "
        found, negated = [], []
        for phrase, canon in self.phrases:
            for m in re.finditer(r"(?<![a-z])" + re.escape(phrase) + r"(?![a-z])", t):
                (negated if NEG.search(t[max(0, m.start() - 28):m.start()]) else found).extend(canon)
                t = t[:m.start()] + " " * (m.end() - m.start()) + t[m.end():]
        found = list(dict.fromkeys(found))
        return found, [n for n in dict.fromkeys(negated) if n not in found]

    # ---------- ML ----------
    def rank(self, symptoms, k=3):
        x = np.zeros(len(self.vocab))
        for s in symptoms:
            x[self.idx[s]] = 1
        z = x @ self.W.T + self.b
        z[self.mask] = -np.inf
        p = np.exp((z - z.max()) / self.T)
        p /= p.sum()
        order = np.argsort(-p, kind="stable")
        out = []
        for c in order[:k]:
            contrib = {s: self.W[c, self.idx[s]] - self.W[:, self.idx[s]].mean() for s in symptoms}
            why = [s for s, _ in sorted(contrib.items(), key=lambda kv: -kv[1])][:4]
            ask = [self.vocab[j] for j in np.argsort(-self.W[c], kind="stable") if x[j] == 0][:3]
            out.append({"name": self.classes[c], "probability": float(p[c]), "evidence": why, "ask_about": ask})
        return out, self.confidence(p, order)

    @staticmethod
    def confidence(p, order):
        """Uncertainty read-out: top-1 mass, margin over runner-up, normalised Shannon entropy."""
        nz = p[p > 0]
        entropy = float(-(nz * np.log(nz)).sum() / np.log(len(nz))) if len(nz) > 1 else 0.0
        top, margin = float(p[order[0]]), float(p[order[0]] - p[order[1]])
        label = "high" if top >= 0.6 and margin >= 0.25 else "moderate" if top >= 0.35 else "low"
        return {"label": label, "top": top, "margin": margin, "entropy": entropy}

    # ---------- orchestration ----------
    def analyze(self, text):
        text = (text or "").strip()
        if not text:
            return {"severity": "info", "headline": "Describe your symptoms to begin.", "conditions": [], "detected": [], "negated": [], "advice": []}
        low = re.sub(r"\s+", " ", text.lower().replace("\u2019", "'"))
        for rx, f in self.flags:
            if rx.search(low):
                return {"severity": "emergency", "crisis": bool(f.get("crisis")), "headline": f["reason"],
                        "detected": [], "conditions": [], "negated": [],
                        "advice": [CRISIS if f.get("crisis") else EMERGENCY, DISCLAIMER]}
        found, negated = self.extract(low)
        ctx = [c for c in self.kb["food_context"] if c in low]
        base = {"detected": found, "negated": negated, "conditions": []}
        if len(found) < 2:
            return {**base, "severity": "info", "headline": "I need a bit more detail.",
                    "advice": ["Mention at least two symptoms, how long you've had them, and anything that makes them better or worse.", DISCLAIMER]}
        conds, confidence = self.rank(found)
        mild = set(found) <= self.mild
        advice = (["Rest, drink fluids, and monitor how you feel.", "See a doctor if symptoms last more than 3 days or get worse."]
                  if mild else ["Book a consultation with a doctor soon, especially if symptoms persist or worsen."])
        if ctx:
            advice.insert(0, "Recent food exposure noted - oral rehydration (ORS) and light food help; seek care if vomiting persists or fever develops.")
        return {**base, "severity": "low" if mild else "moderate", "conditions": conds, "confidence": confidence,
                "headline": "Likely a mild, self-limiting illness" if mild else "Worth discussing with a doctor",
                "advice": advice + [DISCLAIMER]}

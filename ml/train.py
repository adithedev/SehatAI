"""SehatAI training pipeline.

Pipeline
  1. Clean the disease->symptom table (dedupe, strip junk tokens, normalise names).
  2. Augment: the dataset has ONE symptom profile per disease, so we simulate partial,
     noisy patient reports (random symptom dropout + distractor symptoms).
  3. Fit Bernoulli Naive Bayes; compare against baselines on held-out simulated queries.
  4. Tune a temperature on a validation split (calibrates over-confident NB posteriors).
  5. Export weights to web/model.json so the SAME model runs in Python (Flask/CLI) and
     in the browser (free static hosting, no backend needed).

Run:  python ml/train.py
"""
import ast
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.naive_bayes import BernoulliNB, MultinomialNB

ROOT = Path(__file__).resolve().parents[1]
ALPHA = 0.5
N_AUG = 120

# Diseases we deliberately never surface in a consumer demo (alarming / not inferable from symptoms alone)
# Domain prior: the source table has no prevalence information, so common community conditions get a
# modest log-prior boost (otherwise rare neonatal/ICU conditions can outrank a plain flu).
COMMON = {"influenza", "upper respiratory infection", "bronchitis", "gastroenteritis", "gastritis", "asthma",
          "dehydration", "migraine disorders", "infection urinary tract", "hypertensive disease", "anemia",
          "pneumonia", "diabetes", "arthritis", "anxiety state", "gastroesophageal reflux disease",
          "hepatitis", "hypothyroidism", "depressive disorder", "ulcer peptic", "hypoglycemia"}
PRIOR_BOOST = 1.5
DISPLAY_T = 1.5   # conservative temperature for display; the NLL-optimal T on simulated data is overconfident on real text

SUPPRESSED = {"hiv infections", "kidney disease", "decubitus ulcer", "sepsis (invertebrate)", "carcinoma",
              "lymphoma", "adenocarcinoma", "carcinoma breast", "carcinoma colon", "carcinoma of lung",
              "carcinoma prostate", "malignant neoplasms", "primary malignant neoplasm", "neoplasm",
              "neoplasm metastasis", "primary carcinoma of the liver cells", "melanoma", "suicide attempt", "hyperbilirubinemia"}


def clean_name(s: str) -> str:
    return " ".join(s.replace("\xa0", " ").split())


def load():
    df = pd.read_csv(ROOT / "data" / "disease_data.csv").drop(columns=["Unnamed: 0"])
    df["Disease"] = df["Disease"].map(clean_name)
    df["Symptom"] = df["Symptom"].apply(ast.literal_eval).apply(
        lambda xs: sorted({clean_name(x).lower() for x in xs if clean_name(x)}))
    vocab = sorted({s for xs in df["Symptom"] for s in xs})
    return df, vocab


def encode(profile, idx, n):
    v = np.zeros(n, dtype=np.int8)
    for s in profile:
        v[idx[s]] = 1
    return v


def simulate(profiles, n_per, n_feat, idx, rng, noise=0.0, k_range=None):
    """Simulate patient reports. k_range -> exactly k real symptoms (2-4); else random dropout."""
    X, y = [], []
    for c, prof in enumerate(profiles):
        base = [idx[s] for s in prof]
        for _ in range(n_per):
            if k_range:
                k = min(len(base), int(rng.integers(*k_range)))
                keep = rng.choice(base, size=k, replace=False)
            else:
                keep = [b for b in base if rng.random() < rng.uniform(0.4, 0.9)] or [rng.choice(base)]
            v = np.zeros(n_feat, dtype=np.int8)
            v[list(keep)] = 1
            if noise:
                for _ in range(int(rng.random() < noise)):
                    v[rng.integers(n_feat)] = 1  # a distractor symptom unrelated to the disease
            X.append(v); y.append(c)
    return np.array(X), np.array(y)


def present_only_scores(logtheta, X):
    """Open-world scoring: only mentioned symptoms count; absent != 'patient does not have it'."""
    return X @ logtheta.T


def topk(scores, y, k):
    top = np.argsort(-scores, axis=1)[:, :k]
    return float((top == y[:, None]).any(axis=1).mean())


def softmax(z, T=1.0):
    z = z / T
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


def main():
    df, vocab = load()
    idx = {s: i for i, s in enumerate(vocab)}
    n_feat, classes, profiles = len(vocab), df["Disease"].tolist(), df["Symptom"].tolist()
    print(f"{len(classes)} diseases | {n_feat} symptoms (was 399 incl. an empty-string token)")

    rng = np.random.default_rng(42)
    X_tr, y_tr = simulate(profiles, N_AUG, n_feat, idx, rng, noise=0.15)
    # independent seeds for validation (temperature) and test sets
    X_val, y_val = simulate(profiles, 30, n_feat, idx, np.random.default_rng(7), noise=0.2, k_range=(2, 5))
    X_te, y_te = simulate(profiles, 60, n_feat, idx, np.random.default_rng(2026), noise=0.0, k_range=(2, 5))
    X_te_n, y_te_n = simulate(profiles, 60, n_feat, idx, np.random.default_rng(99), noise=1.0, k_range=(3, 6))

    from sklearn.linear_model import LogisticRegression
    X_raw = np.array([encode(p, idx, n_feat) for p in profiles])
    mnb0 = MultinomialNB().fit(X_raw, np.arange(len(classes)))          # the ORIGINAL project's model
    bern = BernoulliNB(alpha=ALPHA).fit(X_tr, y_tr)
    mnb = MultinomialNB(alpha=ALPHA).fit(X_tr, y_tr)
    lr = LogisticRegression(C=2.0, max_iter=400).fit(X_tr, y_tr)

    # every candidate is linear:  score = X @ W.T + b   -> trivially portable to JavaScript
    cands = {
        "Original: MultinomialNB (134 raw rows)": (mnb0.feature_log_prob_, mnb0.class_log_prior_),
        "Bernoulli NB (open-world scoring)": (bern.feature_log_prob_, np.zeros(len(classes))),
        "Multinomial NB + augmentation": (mnb.feature_log_prob_, mnb.class_log_prior_),
        "Logistic Regression + augmentation": (lr.coef_, lr.intercept_),
    }

    def sc(name, X):
        W, bias = cands[name]
        return X @ W.T + bias

    table = []
    for name in cands:
        row = {"model": name,
               "top1": topk(sc(name, X_te), y_te, 1), "top3": topk(sc(name, X_te), y_te, 3),
               "top3_noisy": topk(sc(name, X_te_n), y_te_n, 3), "val_top3": topk(sc(name, X_val), y_val, 3)}
        table.append(row)
        print(f"{name:42s} top1={row['top1']:.3f} top3={row['top3']:.3f} noisy top3={row['top3_noisy']:.3f} (val top3={row['val_top3']:.3f})")

    # model selection on the VALIDATION split only (never the test split)
    best = max((n for n in cands if not n.startswith("Original")), key=lambda n: topk(sc(n, X_val), y_val, 3))
    print("selected:", best)
    W, bias = cands[best]
    val_scores = sc(best, X_val)

    # --- temperature calibration on validation set (minimise NLL) ---
    best_T, best_nll = 1.0, 1e9
    for T in np.linspace(0.3, 8, 78):
        p = softmax(val_scores, T)
        nll = -np.log(p[np.arange(len(y_val)), y_val] + 1e-12).mean()
        if nll < best_nll:
            best_T, best_nll = float(T), float(nll)
    nll_raw = -np.log(softmax(val_scores, 1.0)[np.arange(len(y_val)), y_val] + 1e-12).mean()
    bias = bias + np.array([PRIOR_BOOST if c.lower() in COMMON else 0.0 for c in classes])
    print(f"temperature T={best_T:.2f}  val NLL {nll_raw:.3f} -> {best_nll:.3f}")

    # --- validate knowledge base against vocabulary ---
    kb = json.load(open(ROOT / "web" / "knowledge.json"))
    kb["aliases"] = {a: [c for c in cs if c in idx] for a, cs in kb["aliases"].items()}
    dropped = [a for a, cs in kb["aliases"].items() if not cs]
    kb["aliases"] = {a: cs for a, cs in kb["aliases"].items() if cs}
    kb["mild_set"] = [m for m in kb["mild_set"] if m in idx]
    json.dump(kb, open(ROOT / "web" / "knowledge.json", "w"), indent=1)
    print(f"{len(kb['aliases'])} aliases kept, dropped {len(dropped)} with no vocab match: {dropped}")

    model = {
        "meta": {
            "algorithm": best + " + temperature calibration",
            "n_diseases": len(classes), "n_symptoms": n_feat, "n_train_samples": int(len(X_tr)),
            "temperature": DISPLAY_T, "temperature_nll_optimal": round(best_T, 3), "common_prior_boost": PRIOR_BOOST, "alpha": ALPHA, "val_nll_before": round(float(nll_raw), 3),
            "val_nll_after": round(best_nll, 3), "benchmark": table,
            "eval_note": "Simulated partial-symptom queries (2-5 symptoms) on independent seeds; "
                         "measures separability of the knowledge base, NOT clinical accuracy.",
        },
        "classes": classes,
        "symptoms": vocab,
        "suppressed": [i for i, c in enumerate(classes) if c.lower() in SUPPRESSED],
        "weights": np.round(W, 4).tolist(),
        "bias": np.round(bias, 4).tolist(),
    }
    out = ROOT / "web" / "model.json"
    json.dump(model, open(out, "w"), separators=(",", ":"))
    print(f"saved {out} ({out.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    main()

# Model Card - SehatAI symptom-similarity model

| | |
|---|---|
| **Type** | Multinomial Naive Bayes (log-linear scorer) + temperature-scaled softmax |
| **Inputs** | Binary vector over 398 symptom features, extracted from free text (98 lay-term aliases, negation-aware) |
| **Outputs** | Ranked top-3 conditions with calibrated probabilities, per-symptom evidence, confidence (top-1, margin, entropy) |
| **Training data** | `data/disease_data.csv` - 134 diseases, one symptom profile each, augmented to 16,080 simulated patient reports (random symptom dropout + distractor symptoms) |
| **Selection** | 4 candidates compared on a validation split (seed 7); test sets use independent seeds (2026, 99) |
| **Calibration** | Temperature fitted on validation NLL (0.327 → 0.303 at T = 0.70); app displays with conservative T = 1.5 |
| **Prior** | +1.5 log-prior boost on 21 common community conditions (the source table has no prevalence data) |
| **Artifact** | `web/model.json` (~430 KB), no pickle; identical inference in Python (`sehat/engine.py`) and browser (`web/engine.js`), enforced by `tests/test_parity.py` |

## Results
Top-3 accuracy on simulated 2-5 symptom queries: **97.5 %** (top-1 88.9 %). With distractor symptoms: 99.6 % top-3.
Logistic Regression scored 85.4 % - worse, because one profile per class gives a discriminative model too little signal.

## What these numbers mean - and don't
The data contain **one profile per disease**, so the benchmark measures *separability of the knowledge base*, not clinical accuracy.
Simulated queries are drawn from the same profiles used to train, so scores are optimistic by construction.
No real patient data was used or evaluated.

## Known limitations
- Naive Bayes assumes conditionally independent symptoms; probabilities are *similarity*, not diagnostic probability.
- No severity, duration, age, sex, or comorbidity inputs.
- English only; lay-term coverage limited to 98 aliases.
- Rare/alarming conditions (19, incl. cancers, HIV, kidney disease) are suppressed on purpose.

## Intended use
Portfolio/educational demonstration of explainable ML and safety-gated triage. **Not** for clinical use, self-diagnosis, or any decision about care.

## Safety design
Regex red-flag rules (cardiac, stroke, bleeding, collapse, breathing, mental-health crisis) run *before* the model and escalate to 112 / Tele-MANAS 14416.

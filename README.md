<div align="center">

<img src="web/sehat_logo.png" alt="SehatAI" width="150">

# SehatAI - Explainable Symptom Triage

**An ML-powered health companion that shows its reasoning - and runs 100 % in your browser.**

[![CI](https://github.com/adithedev/SehatAI/actions/workflows/ci.yml/badge.svg)](https://github.com/adithedev/SehatAI/actions)
![Python](https://img.shields.io/badge/python-3.10+-2D5F8D) ![JS](https://img.shields.io/badge/inference-in--browser-00A896) ![License](https://img.shields.io/badge/license-MIT-blue)

[**Live demo**]([https://adi-thedev-portfolio.vercel.app](https://sehat-ai-flame.vercel.app/)) · [Model card](MODEL_CARD.md) · [GitHub](https://github.com/adithedev) · [LinkedIn](https://www.linkedin.com/in/adi-thedev/)

</div>

> ⚠️ Educational project. **Not a medical device and not a diagnosis.**

## What it does
Type symptoms in plain English (*"fever, sore throat and body ache but no cough"*). SehatAI

1. checks **clinical red flags first** (chest pain, bleeding, stroke signs, self-harm → 112 / Tele-MANAS 14416),
2. extracts symptoms with an **NLP layer** - 98 lay-term aliases, word-boundary matching, **negation** handling,
3. ranks **134 conditions** with a calibrated Naive Bayes model,
4. **explains** each ranking (which symptoms drove it), reports **model confidence** (top-1, margin, entropy) and suggests what to check next - tap a suggestion to refine the same consultation.

No server, no API keys, no tracking: the 430 KB model ships as JSON and runs on-device, so hosting is free.

## Architecture
```mermaid
flowchart LR
  A[User text] --> B{Red-flag regex<br/>safety gate}
  B -- match --> E[Emergency + helpline]
  B -- clear --> C[NLP extraction<br/>aliases · negation · masking]
  C --> D[Naive Bayes scorer<br/>W·x + b]
  D --> F[Temperature-scaled softmax]
  F --> G[Top-3 + evidence<br/>+ confidence + next questions]
```
`ml/train.py` → `web/model.json` → loaded by **both** `sehat/engine.py` (CLI, Flask) and `web/engine.js` (browser). `tests/test_parity.py` proves the two give identical output.

## Results (read this part honestly)
| Model | top-1 | top-3 | top-3 noisy |
|---|---|---|---|
| Original: MultinomialNB on 134 raw rows | 88.9 % | 97.5 % | 99.7 % |
| Bernoulli NB (open-world scoring) | 83.8 % | 96.2 % | 99.0 % |
| **Multinomial NB + augmentation (deployed)** | **88.9 %** | **97.5 %** | **99.6 %** |
| Logistic Regression + augmentation | 66.4 % | 85.4 % | 95.0 % |

Evaluated on simulated 2-5 symptom queries from independent seeds; model chosen on a separate validation split. The source data has **one profile per disease**, so this measures *separability*, **not clinical accuracy** - and Naive Bayes variants essentially tie. What v2 actually improves is robustness (negation, word boundaries), **calibration** (val NLL 0.327 → 0.303), **explainability** and **safety**. See [MODEL_CARD.md](MODEL_CARD.md).

## Engineering highlights
- **Reproducible**: `python ml/train.py` regenerates byte-identical weights (CI enforces it).
- **Python ↔ JS parity test** - found and fixed a real tie-breaking divergence (NumPy unstable argsort vs JS stable sort).
- **No pickle**: portable JSON weights, no scikit-learn version warnings at runtime; inference is pure NumPy / plain JS.
- **15 pytest tests**: red-flag escalation, crisis route, negation, substring false-positives, probability validity, confidence sanity, parity.
- XSS-safe rendering, mobile navigation, keyboard-friendly, `prefers-reduced-motion` respected.

## Run locally
```bash
pip install -r requirements.txt
python -m http.server -d web 8000          # → http://localhost:8000
python -m sehat.cli                        # terminal chatbot
python server/app.py                       # optional REST API: POST /api/analyze
pip install -r requirements-dev.txt
python ml/train.py                         # retrain + regenerate web/model.json
pytest                                     # tests (needs Node.js for the parity test)
```

## Deploy free (Vercel) - 2 minutes
1. Push to GitHub. 2. [vercel.com](https://vercel.com) → **Add New → Project** → import the repo.
3. Framework preset **Other**; output directory `web` is already set in `vercel.json`. 4. Deploy, then link the URL from your portfolio.

## Structure
```
web/        static app - chat, profile, prescriptions, model insights, about (original UI)
sehat/      pure-NumPy inference engine + CLI
ml/         training, benchmarking, calibration, export
server/     optional Flask API
tests/      pytest suite incl. Python/JS parity
data/       source disease-symptom table
notebooks/  original exploration notebook
```

Built by **Adi** - [portfolio](https://adi-thedev-portfolio.vercel.app) · [GitHub](https://github.com/adithedev) · [LinkedIn](https://www.linkedin.com/in/adi-thedev/)

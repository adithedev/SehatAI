"""Optional REST API (Render / Hugging Face Spaces / local). The static web app does NOT need it:
the model runs in-browser, so Vercel free hosting alone is enough for the portfolio demo."""
import os
import sys
from pathlib import Path

from flask import Flask, jsonify, request
from flask_cors import CORS

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sehat import SehatEngine  # noqa: E402

app = Flask(__name__)
CORS(app)
engine = SehatEngine()


@app.get("/api/health")
def health():
    return jsonify(status="ok", model=engine.meta["algorithm"], diseases=engine.meta["n_diseases"])


@app.post("/api/analyze")
def analyze():
    text = (request.get_json(silent=True) or {}).get("symptoms", "")
    if not str(text).strip():
        return jsonify(error="Provide a 'symptoms' string"), 400
    return jsonify(engine.analyze(str(text)[:1000]))


@app.get("/api/model")
def model_info():
    return jsonify(engine.meta)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)))

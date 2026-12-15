/*!
 * SehatAI inference engine (browser + Node).
 * Line-for-line port of sehat/engine.py - both read the SAME model.json / knowledge.json,
 * and tests/test_parity.py asserts they produce identical output.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SehatEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const NEG = /\b(no|not|without|never|denies|don'?t have|do not have|dont have|free of)\b(\W+\w+){0,3}\W*$/;
  const DISCLAIMER = "Informational only - not a medical diagnosis. Consult a qualified doctor.";
  const EMERGENCY = "Call 112 (India emergency) or go to the nearest hospital now.";
  const CRISIS = "You are not alone. In India, call Tele-MANAS at 14416 (24x7, free) or 112 right now, and reach out to someone you trust.";
  const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  class SehatEngine {
    constructor(model, kb) {
      Object.assign(this, { meta: model.meta, classes: model.classes, vocab: model.symptoms, W: model.weights, b: model.bias, T: model.meta.temperature, kb });
      this.mask = new Set(model.suppressed);
      this.idx = new Map(this.vocab.map((s, i) => [s, i]));
      this.mild = new Set(kb.mild_set);
      const ph = new Map(this.vocab.filter(Boolean).map((s) => [s, [s]]));
      Object.entries(kb.aliases).forEach(([a, c]) => ph.set(a, c)); // aliases override identical raw terms
      this.phrases = [...ph.entries()].sort((a, b) => b[0].length - a[0].length);
      this.phraseRx = this.phrases.map(([p, c]) => [new RegExp("(?<![a-z])" + escRx(p) + "(?![a-z])", "g"), c]);
      this.flags = kb.red_flags.map((f) => [new RegExp(f.pattern), f]);
      // column means -> per-symptom evidence ("why did the model rank this?")
      this.colMean = this.vocab.map((_, j) => this.W.reduce((s, r) => s + r[j], 0) / this.W.length);
    }

    /* NLP: symptom extraction with word boundaries, overlap masking and negation */
    extract(text) {
      let t = " " + text.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ") + " ";
      const found = [], neg = [];
      for (const [rx, canon] of this.phraseRx) {
        rx.lastIndex = 0;
        let m;
        while ((m = rx.exec(t))) {
          (NEG.test(t.slice(Math.max(0, m.index - 28), m.index)) ? neg : found).push(...canon);
          t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length);
        }
      }
      const f = [...new Set(found)];
      return [f, [...new Set(neg)].filter((n) => !f.includes(n))];
    }

    /* ML: temperature-scaled softmax over a linear (Naive Bayes) scorer */
    posterior(symptoms) {
      const present = symptoms.map((s) => this.idx.get(s));
      const z = this.W.map((row, c) => (this.mask.has(c) ? -Infinity : present.reduce((a, j) => a + row[j], this.b[c])));
      const mx = Math.max(...z);
      const e = z.map((v) => Math.exp((v - mx) / this.T));
      const sum = e.reduce((a, b) => a + b, 0);
      return { p: e.map((v) => v / sum), present };
    }

    rank(symptoms, k = 3) {
      const { p, present } = this.posterior(symptoms);
      const order = p.map((v, c) => [c, v]).sort((a, b) => b[1] - a[1]);
      const conditions = order.slice(0, k).map(([c, pc]) => {
        const why = symptoms.map((s) => [s, this.W[c][this.idx.get(s)] - this.colMean[this.idx.get(s)]])
          .sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
        const ask = this.W[c].map((w, j) => [j, w]).filter(([j]) => !present.includes(j))
          .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([j]) => this.vocab[j]);
        return { name: this.classes[c], probability: pc, evidence: why, ask_about: ask };
      });
      return { conditions, confidence: this.confidence(p, order) };
    }

    /* Uncertainty read-out: top-1 mass, margin over runner-up, normalised Shannon entropy */
    confidence(p, order) {
      const active = p.filter((v) => v > 0).length;
      const H = -p.reduce((a, v) => a + (v > 0 ? v * Math.log(v) : 0), 0);
      const entropy = active > 1 ? H / Math.log(active) : 0;
      const top = order[0][1], margin = top - order[1][1];
      const label = top >= 0.6 && margin >= 0.25 ? "high" : top >= 0.35 ? "moderate" : "low";
      return { label, top, margin, entropy };
    }

    analyze(text) {
      text = (text || "").trim();
      if (!text) return { severity: "info", headline: "Describe your symptoms to begin.", conditions: [], detected: [], negated: [], advice: [] };
      const low = text.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ");
      for (const [rx, f] of this.flags)
        if (rx.test(low))
          return { severity: "emergency", crisis: !!f.crisis, headline: f.reason, detected: [], negated: [], conditions: [], advice: [f.crisis ? CRISIS : EMERGENCY, DISCLAIMER] };
      const [found, negated] = this.extract(low);
      const ctx = this.kb.food_context.filter((c) => low.includes(c));
      const base = { detected: found, negated, conditions: [] };
      if (found.length < 2)
        return { ...base, severity: "info", headline: "I need a bit more detail.", advice: ["Mention at least two symptoms, how long you've had them, and anything that makes them better or worse.", DISCLAIMER] };
      const { conditions, confidence } = this.rank(found);
      const mild = found.every((s) => this.mild.has(s));
      const advice = mild
        ? ["Rest, drink fluids, and monitor how you feel.", "See a doctor if symptoms last more than 3 days or get worse."]
        : ["Book a consultation with a doctor soon, especially if symptoms persist or worsen."];
      if (ctx.length) advice.unshift("Recent food exposure noted - oral rehydration (ORS) and light food help; seek care if vomiting persists or fever develops.");
      return { ...base, severity: mild ? "low" : "moderate", conditions, confidence,
        headline: mild ? "Likely a mild, self-limiting illness" : "Worth discussing with a doctor", advice: [...advice, DISCLAIMER] };
    }
  }
  return SehatEngine;
});

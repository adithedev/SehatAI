/* SehatAI - in-browser inference. Mirrors sehat/engine.py (same model.json, same logic). */
const NEG = /\b(no|not|without|never|denies|don'?t have|do not have|dont have|free of)\b(\W+\w+){0,3}\W*$/;
const DISCLAIMER = "Informational only - not a medical diagnosis. Consult a qualified doctor.";
const EMERGENCY = "Call 112 (India emergency) or go to the nearest hospital now.";
const CRISIS = "You are not alone. In India, call Tele-MANAS at 14416 (24x7, free) or 112 right now, and reach out to someone you trust.";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

class Engine {
  constructor(m, kb) {
    Object.assign(this, { meta: m.meta, classes: m.classes, vocab: m.symptoms, W: m.weights, b: m.bias, T: m.meta.temperature, kb });
    this.mask = new Set(m.suppressed);
    this.idx = new Map(this.vocab.map((s, i) => [s, i]));
    this.mild = new Set(kb.mild_set);
    const ph = new Map(this.vocab.filter(Boolean).map((s) => [s, [s]]));
    Object.entries(kb.aliases).forEach(([a, c]) => ph.set(a, c));
    this.phrases = [...ph.entries()].sort((a, b) => b[0].length - a[0].length);
    this.flags = kb.red_flags.map((f) => [new RegExp(f.pattern), f]);
    // column means, used for per-symptom evidence ("why this prediction?")
    this.colMean = this.vocab.map((_, j) => this.W.reduce((s, r) => s + r[j], 0) / this.W.length);
  }
  extract(text) {
    let t = " " + text.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ") + " ";
    const found = [], neg = [];
    for (const [phrase, canon] of this.phrases) {
      const rx = new RegExp("(?<![a-z])" + phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![a-z])", "g");
      let m;
      while ((m = rx.exec(t))) {
        (NEG.test(t.slice(Math.max(0, m.index - 28), m.index)) ? neg : found).push(...canon);
        t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length);
      }
    }
    const f = [...new Set(found)];
    return [f, [...new Set(neg)].filter((n) => !f.includes(n))];
  }
  rank(symptoms, k = 3) {
    const present = symptoms.map((s) => this.idx.get(s));
    const z = this.W.map((row, c) => (this.mask.has(c) ? -Infinity : present.reduce((a, j) => a + row[j], this.b[c])));
    const mx = Math.max(...z);
    const e = z.map((v) => Math.exp((v - mx) / this.T));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map((v, c) => [c, v / sum]).sort((a, b) => b[1] - a[1]).slice(0, k).map(([c, p]) => {
      const why = symptoms.map((s) => [s, this.W[c][this.idx.get(s)] - this.colMean[this.idx.get(s)]]).sort((a, b) => b[1] - a[1]).slice(0, 4).map((x) => x[0]);
      const ask = this.W[c].map((w, j) => [j, w]).filter(([j]) => !present.includes(j)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([j]) => this.vocab[j]);
      return { name: this.classes[c], probability: p, evidence: why, ask_about: ask };
    });
  }
  analyze(text) {
    text = (text || "").trim();
    if (!text) return { severity: "info", headline: "Describe your symptoms to begin.", conditions: [], detected: [], negated: [], advice: [] };
    const low = text.toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, " ");
    for (const [rx, f] of this.flags)
      if (rx.test(low)) return { severity: "emergency", crisis: !!f.crisis, headline: f.reason, detected: [], negated: [], conditions: [], advice: [f.crisis ? CRISIS : EMERGENCY, DISCLAIMER] };
    const [found, negated] = this.extract(low);
    const ctx = this.kb.food_context.filter((c) => low.includes(c));
    const base = { detected: found, negated, conditions: [] };
    if (found.length < 2) return { ...base, severity: "info", headline: "I need a bit more detail.", advice: ["Mention at least two symptoms, how long you've had them, and anything that makes them better or worse.", DISCLAIMER] };
    const mild = found.every((s) => this.mild.has(s));
    const advice = mild ? ["Rest, drink fluids, and monitor how you feel.", "See a doctor if symptoms last more than 3 days or get worse."] : ["Book a consultation with a doctor soon, especially if symptoms persist or worsen."];
    if (ctx.length) advice.unshift("Recent food exposure noted - oral rehydration (ORS) and light food help; seek care if vomiting persists or fever develops.");
    return { ...base, severity: mild ? "low" : "moderate", conditions: this.rank(found), headline: mild ? "Likely a mild, self-limiting illness" : "Worth discussing with a doctor", advice: [...advice, DISCLAIMER] };
  }
}

/* ---------------- UI ---------------- */
let engine;
const SEV = { emergency: ["Emergency", "#ff5d6c"], moderate: ["Consult a doctor", "#ffb454"], low: ["Self-care likely", "#3ddc97"], info: ["More info needed", "#7aa2ff"] };
const chips = (a, cls = "") => a.map((x) => `<span class="chip ${cls}">${esc(x)}</span>`).join("");

function render(r, ms) {
  const [label, color] = SEV[r.severity];
  const conds = r.conditions.map((c, i) => `
    <details class="cond" ${i === 0 ? "open" : ""}>
      <summary><span class="rank">${i + 1}</span><span class="cname">${esc(cap(c.name))}</span>
        <span class="bar"><i style="width:${Math.max(3, c.probability * 100).toFixed(1)}%"></i></span><b>${(c.probability * 100).toFixed(0)}%</b></summary>
      <div class="why"><p class="k">Why the model ranked this</p>${chips(c.evidence, "ev")}
        <p class="k">Symptoms worth checking for next</p>${chips(c.ask_about, "ask")}</div>
    </details>`).join("");
  $("#result").innerHTML = `
    <div class="banner ${r.severity}" style="--c:${color}"><span class="dot"></span><div><small>${label}</small><h3>${esc(r.headline)}</h3></div></div>
    ${r.detected.length ? `<p class="k">Symptoms understood</p><div>${chips(r.detected, "ok")}${chips(r.negated || [], "neg")}</div>` : ""}
    ${conds ? `<p class="k">Most similar conditions <em>(similarity, not diagnosis)</em></p>${conds}` : ""}
    <ul class="advice">${r.advice.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
    ${r.severity === "emergency" ? "" : `<p class="trace">Inference: ${ms.toFixed(1)} ms in your browser · ${engine.meta.n_diseases} conditions × ${engine.meta.n_symptoms} features · no data sent anywhere</p>`}`;
  $("#result").hidden = false;
  $("#result").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function insights(m) {
  const best = m.benchmark.find((b) => b.model.startsWith("Multinomial NB + aug")) || m.benchmark[0];
  $("#stats").innerHTML = [[m.n_diseases, "conditions"], [m.n_symptoms, "symptom features"], [m.n_train_samples.toLocaleString(), "augmented samples"], [(best.top3 * 100).toFixed(1) + "%", "top-3 on simulated queries"]]
    .map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
  $("#bench").innerHTML = m.benchmark.map((b) => `
    <div class="brow"><span>${esc(b.model)}</span>
      <div class="bars"><div><i style="width:${b.top3 * 100}%"></i><em>top-3 ${(b.top3 * 100).toFixed(1)}%</em></div>
      <div class="n"><i style="width:${b.top3_noisy * 100}%"></i><em>noisy ${(b.top3_noisy * 100).toFixed(1)}%</em></div></div></div>`).join("");
  $("#algo").textContent = m.algorithm;
}

async function init() {
  const [m, kb] = await Promise.all([fetch("model.json").then((r) => r.json()), fetch("knowledge.json").then((r) => r.json())]);
  engine = new Engine(m, kb);
  insights(m.meta);
  $("#analyze").disabled = false;
  const run = () => { const t0 = performance.now(); const r = engine.analyze($("#input").value); render(r, performance.now() - t0); };
  $("#analyze").addEventListener("click", run);
  $("#input").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run(); });
  document.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => { $("#input").value = b.dataset.ex; run(); }));
}
init().catch((e) => { $("#result").hidden = false; $("#result").innerHTML = `<p class="k">Could not load model: ${esc(e.message)}. Serve this folder over HTTP (e.g. <code>python -m http.server -d web</code>).</p>`; });

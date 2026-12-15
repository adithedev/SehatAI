/* Model Insights page - renders straight from model.json so the page can never drift from the shipped model. */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
fetch("model.json").then((r) => r.json()).then((m) => {
  const meta = m.meta, bench = meta.benchmark;
  const chosen = bench.find((b) => b.model.startsWith("Multinomial NB + aug")) || bench[0];
  document.getElementById("algo").textContent = meta.algorithm;
  document.getElementById("tdisp").textContent = meta.temperature;
  document.getElementById("nsupp").textContent = m.suppressed.length;
  document.getElementById("kpis").innerHTML = [
    [meta.n_diseases, "conditions modelled"], [meta.n_symptoms, "symptom features"],
    [meta.n_train_samples.toLocaleString(), "augmented training samples"], [(chosen.top3 * 100).toFixed(1) + "%", "top-3 (simulated queries)"],
  ].map(([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("");
  document.getElementById("bench").innerHTML = bench.map((b) => `
    <div class="bench-row ${b === chosen ? "best" : ""}">
      <span class="bn">${esc(b.model)}${b === chosen ? '<span class="tag">deployed</span>' : ""}</span>
      <div class="bars">
        <div><i style="width:${(b.top3 * 100).toFixed(1)}%"></i><em>top-3 ${(b.top3 * 100).toFixed(1)}%</em></div>
        <div class="n"><i style="width:${(b.top3_noisy * 100).toFixed(1)}%"></i><em>noisy ${(b.top3_noisy * 100).toFixed(1)}%</em></div>
      </div></div>`).join("");
  document.getElementById("cal").innerHTML = `<span>Validation NLL</span><b>${meta.val_nll_before}</b><span>→ after temperature scaling (T=${meta.temperature_nll_optimal})</span><b>${meta.val_nll_after}</b>`;
}).catch((e) => { document.getElementById("algo").textContent = "could not load model.json (" + e.message + ")"; });

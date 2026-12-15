/* SehatAI chat - runs the ML engine fully in the browser (no backend, no API keys, nothing leaves the device). */
(() => {
  const $ = (id) => document.getElementById(id);
  const startForm = $("start-form"), startInput = $("startInput");
  const chatForm = $("chat-form"), chatInput = $("chatInput");
  const chat = $("chat"), centerPrompt = $("centerPrompt");

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  let engine = null;
  let lay = new Map();          // canonical clinical term -> plain-language label
  let session = [];             // user messages in the current consultation (analysis is cumulative)
  let busy = false;

  /* ---------- persistence (shared with Profile page via the same localStorage key) ---------- */
  const readData = () => { try { return JSON.parse(localStorage.getItem("sehatData") || "{}"); } catch { return {}; } };
  function saveConsultation(r, query) {
    try {
      const d = readData();
      d.consultations = d.consultations || [];
      d.consultations.push({
        id: Date.now(), date: new Date().toISOString(), query,
        symptoms: r.detected, severity: r.severity,
        topCondition: r.conditions[0] ? r.conditions[0].name : null,
      });
      d.consultations = d.consultations.slice(-100);
      localStorage.setItem("sehatData", JSON.stringify(d));
    } catch { /* storage unavailable (private mode) - non-fatal */ }
  }

  /* ---------- UI helpers ---------- */
  function addMessage(html, role, extraClass = "") {
    const msg = document.createElement("div");
    msg.className = `message ${role}`;
    msg.innerHTML = `<div class="bubble ${extraClass}">${html}</div>`;
    chat.appendChild(msg);
    msg.scrollIntoView({ behavior: "smooth", block: "end" });
    return msg;
  }
  const label = (s) => esc(cap(lay.get(s) || s));
  const chips = (arr, cls) => arr.map((x) => `<span class="chip ${cls}">${label(x)}</span>`).join("");

  const SEV = {
    emergency: ["Emergency", "sev-emergency"],
    moderate: ["Consult a doctor", "sev-moderate"],
    low: ["Self-care likely", "sev-low"],
    info: ["More detail needed", "sev-info"],
  };

  function renderResult(r, ms) {
    const [tag, cls] = SEV[r.severity] || SEV.info;
    let h = `<div class="sev-banner ${cls}"><span class="sev-dot"></span><div><small>${tag}</small><strong>${esc(r.headline)}</strong></div></div>`;

    if (r.detected.length || (r.negated && r.negated.length)) {
      h += `<div class="res-block"><p class="res-k">Symptoms understood</p><div>${chips(r.detected, "ok")}${chips(r.negated || [], "neg")}</div></div>`;
    }

    if (r.conditions.length) {
      const conf = r.confidence;
      h += `<div class="res-block"><p class="res-k">Most similar conditions <em>similarity, not diagnosis</em></p>`;
      h += r.conditions.map((c, i) => `
        <details class="cond" ${i === 0 ? "open" : ""}>
          <summary><span class="rank">${i + 1}</span><span class="cname">${esc(cap(c.name))}</span>
            <span class="bar"><i style="width:${Math.max(3, c.probability * 100).toFixed(1)}%"></i></span><b>${(c.probability * 100).toFixed(0)}%</b></summary>
          <div class="why">
            <p class="res-k">Why the model ranked this</p>${chips(c.evidence, "ev")}
            <p class="res-k">Tap to add a symptom you also have</p>
            ${c.ask_about.map((x) => `<button type="button" class="chip ask" data-follow="${esc(lay.get(x) || x)}">+ ${label(x)}</button>`).join("")}
          </div>
        </details>`).join("");
      h += `</div>`;
      if (conf) {
        h += `<div class="res-block conf conf-${conf.label}"><p class="res-k">Model confidence</p>
          <div class="conf-row"><span class="conf-label">${cap(conf.label)}</span>
          <span class="conf-meter"><i style="width:${(conf.top * 100).toFixed(0)}%"></i></span></div>
          <p class="conf-note">Top match ${(conf.top * 100).toFixed(0)}% · lead over runner-up ${(conf.margin * 100).toFixed(0)} pts · uncertainty (entropy) ${conf.entropy.toFixed(2)}.
          ${conf.label === "low" ? "The model is unsure - add more symptoms above for a sharper estimate." : ""}</p></div>`;
      }
    }

    const helpline = r.severity === "emergency"
      ? `<a class="call-btn" href="tel:${r.crisis ? "14416" : "112"}">${r.crisis ? "Call Tele-MANAS 14416" : "Call 112 now"}</a>` : "";
    h += `<ul class="advice">${r.advice.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>${helpline}`;
    if (r.severity !== "emergency" && engine)
      h += `<p class="trace">Inference ${ms.toFixed(1)} ms · on-device · ${engine.meta.n_diseases} conditions × ${engine.meta.n_symptoms} features</p>`;
    return h;
  }

  /* ---------- flow ---------- */
  function showChat() {
    centerPrompt.classList.add("hidden");
    chat.classList.remove("hidden");
    chatForm.classList.remove("hidden");
  }

  async function ask(text) {
    text = text.trim();
    if (!text || busy) return;
    if (!engine) { addMessage("The model is still loading - give it a second and try again.", "assistant"); return; }
    busy = true;
    showChat();
    addMessage(esc(text), "user");
    session.push(text);

    const typing = addMessage('<span class="typing"><i></i><i></i><i></i></span> Analyzing with the on-device model…', "assistant", "loading");
    await new Promise((r) => setTimeout(r, 450));            // brief pause so the response feels conversational
    const t0 = performance.now();
    const r = engine.analyze(session.join(". "));            // cumulative: follow-ups refine the same consultation
    const ms = performance.now() - t0;
    typing.remove();
    addMessage(renderResult(r, ms), "assistant");
    if (r.conditions.length || r.severity === "emergency") saveConsultation(r, session.join(". "));
    busy = false;
  }

  function submit(e, input) { e.preventDefault(); const t = input.value; input.value = ""; ask(t); }
  startForm.addEventListener("submit", (e) => submit(e, startInput));
  chatForm.addEventListener("submit", (e) => submit(e, chatInput));

  // follow-up chips + example chips (event delegation)
  chat.addEventListener("click", (e) => {
    const b = e.target.closest("[data-follow]");
    if (b) ask(`I also have ${b.dataset.follow}`);
  });
  document.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => ask(b.dataset.ex)));

  // quick actions
  $("qCheck").addEventListener("click", () => { startInput.focus(); startInput.placeholder = "e.g. fever, sore throat and body ache since yesterday…"; });
  $("qMeds").addEventListener("click", () => { location.href = "prescriptions.html"; });
  $("qTips").addEventListener("click", () => {
    showChat();
    addMessage(`<strong>Everyday health tips</strong><ul class="advice">
      <li>Drink 2-3 litres of water daily; use ORS if you have loose motions or vomiting.</li>
      <li>Aim for 7-8 hours of sleep - recovery from most mild illnesses depends on it.</li>
      <li>Wash hands before meals and after using the washroom.</li>
      <li>Fever lasting more than 3 days, or any trouble breathing, needs a doctor.</li></ul>`, "assistant");
  });

  // new consultation
  $("newChatBtn").addEventListener("click", () => {
    session = []; chat.innerHTML = "";
    chat.classList.add("hidden"); chatForm.classList.add("hidden"); centerPrompt.classList.remove("hidden");
    startInput.focus();
  });

  /* ---------- boot ---------- */
  async function init() {
    const pill = $("modelPillText");
    try {
      const [m, kb] = await Promise.all([fetch("model.json").then((r) => r.json()), fetch("knowledge.json").then((r) => r.json())]);
      engine = new SehatEngine(m, kb);
      // reverse alias map: canonical term -> a plain-language label (only unambiguous 1:1 aliases)
      Object.entries(kb.aliases).forEach(([a, c]) => {
        if (c.length === 1 && (!lay.has(c[0]) || a.length < lay.get(c[0]).length) && a !== c[0]) lay.set(c[0], a);
      });
      pill.textContent = `On-device ML · ${m.meta.n_diseases} conditions · ${m.meta.n_symptoms} features · private`;
    } catch (err) {
      pill.textContent = "Model failed to load";
      console.error(err);
      addMessage(`Could not load the model: ${esc(err.message)}. If you opened this file directly, serve the folder over HTTP (<code>python -m http.server -d web</code>).`, "assistant");
      showChat();
    }
  }
  init();
})();

/* OmniTeX desktop shell — Open → Review → Export wizard.
 * Talks to the Rust commands (run_preflight / run_convert / home_dir /
 * reveal_path) which spawn the offline omnitex-cli sidecar. */

const { invoke } = window.__TAURI__.core;
const { open } = window.__TAURI__.dialog;

/* ---------- user templates (Phase 4 items 24/28) ---------- */
async function addTemplate() {
  const path = await open({
    multiple: false,
    filters: [{ name: "LaTeX templates", extensions: ["zip", "cls"] }],
  });
  if (!path) return;
  try {
    const report = await invoke("run_template_cli", { args: ["template", "add", String(path), "--json"] });
    // run_cli slices the OMNITEX_JSON markers — render the review screen
    const status = $("template-status");
    const flagged = (report.profile?.mappings ?? []).filter((m) => m.status === "flagged");
    const rejected = report.profile?.rejected ?? [];
    const trial = report.trialCompile;
    const trialText = trial?.ran
      ? trial.ok
        ? "trial compile OK"
        : trial.missingPackages?.length
          ? `missing packages: ${trial.missingPackages.join(", ")}`
          : "sample did not compile (missing figures?) — conversion still works"
      : "trial compile skipped (no TeX engine)";
    status.innerHTML =
      `Imported <strong>${esc(report.profile?.name ?? report.id)}</strong> (id <code>${esc(report.id)}</code>) — ` +
      `${esc(report.profile?.documentclass ?? "")}, ${esc(report.profile?.engine ?? "")}, ${esc(report.profile?.bibliography ?? "")}. ` +
      `${report.profile?.files?.length ?? 0} files kept, ${rejected.length} rejected. ${esc(trialText)}` +
      (flagged.length
        ? `<br><span class="warn">Unmapped slots — complete them yourself: ${flagged.map((m) => esc(m.slot)).join(", ")}</span>`
        : "<br>All slots mapped.");
  } catch (err) {
    $("template-status").textContent = String(err).split("\n")[0];
  }
}

/* ---------- static target catalogue ---------------------------------------
 * GENERATED source of truth: app/targets-data.js (from the registry in
 * src/core/targets/targets.ts via scripts/sync-targets.mjs — Phase 3 item 20).
 * The fallback below only covers a shell started without the generated file.
 * ------------------------------------------------------------------------ */
const TARGETS_FALLBACK = [
  { id: "generic-article", name: "Generic article", pub: "Journal-agnostic (default)", bundled: true, engine: "pdflatex", note: "Compiles with any TeX Live from the last decade — use it when the journal has no class of its own." },
  { id: "acmart", name: "ACM", pub: "acmart · XeLaTeX", bundled: true, engine: "xelatex", note: "ACM sigconf/review. Set review + anonymous flags yourself at submission time. Compiler must be XeLaTeX in Overleaf." },
  { id: "elsarticle", name: "Elsevier", pub: "elsarticle", bundled: true, engine: "pdflatex", note: "Elsevier preprint/12pt with \\corref, \\ead and \\affiliation macros. CAS templates are a different family — not covered yet." },
  { id: "softwarex", name: "SoftwareX", pub: "Elsevier · elsarticle (authoryear)", bundled: true, engine: "pdflatex", note: "SoftwareX uses elsarticle with author-year references; \\journal{SoftwareX} is emitted. Complete the journal's 'Current code version' block from the author pack before submitting." },
  { id: "sn-jnl", name: "Springer Nature", pub: "sn-jnl", bundled: false, engine: "pdflatex", note: "Bring-your-own class: import sn-jnl.cls + sn-basic.bst from the journal's author pack. A standalone preview-main.tex compiles meanwhile." },
  { id: "lre", name: "Lang. Resources & Evaluation", pub: "Springer · sn-jnl + APA 7", bundled: false, engine: "pdflatex", note: "Springer's template with the sn-apa reference style (author-year). Import sn-jnl.cls and sn-apa.bst from the author pack; a standalone preview compiles meanwhile." },
  { id: "interact", name: "Taylor & Francis", pub: "Taylor & Francis", bundled: false, engine: "pdflatex", note: "Bring-your-own only: interact.cls ships without a licence statement, so import it from the T&F author pack. A standalone preview compiles meanwhile." },
];
const TARGETS = Array.isArray(window.OMNITEX_TARGETS) && window.OMNITEX_TARGETS.length > 0
  ? window.OMNITEX_TARGETS.map((t) => ({ pub: t.publisher, ...t }))
  : TARGETS_FALLBACK;

/* ---------- state ---------- */
let filePath = null;
let preflight = null;
let selectedTarget = null;
let lastOutDir = null;
let lastZipPath = null;
let lastReportPath = null;

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);

function show(screen) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  $(screen).classList.add("active");
  const n = { "screen-open": 1, "screen-review": 2, "screen-result": 3 }[screen];
  document.querySelectorAll(".step").forEach((st) => {
    st.classList.remove("active");
    if (Number(st.dataset.step) < n) { st.disabled = false; }
  });
  document.querySelector(`.step[data-step="${n}"]`).classList.add("active");
}

function showError(msg) {
  const bar = $("error-bar");
  bar.textContent = msg;
  bar.classList.remove("hidden");
}

function clearError() { $("error-bar").classList.add("hidden"); }

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/* ---------- step 1: open ---------- */
const dz = $("dropzone");

$("btn-pick").addEventListener("click", pickFile);
$("btn-change").addEventListener("click", pickFile);
dz.addEventListener("click", (e) => { if (e.target.tagName !== "BUTTON") pickFile(); });
dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") pickFile(); });
["dragover", "dragenter"].forEach((ev) =>
  dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) =>
  dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
dz.addEventListener("drop", async (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".docx")) {
    showError("OmniTeX reads Word .docx files — that's not one.");
    return;
  }
  await setFile(file.path);
});

async function pickFile() {
  clearError();
  const path = await open({
    multiple: false,
    filters: [{ name: "Word document", extensions: ["docx"] }],
  });
  if (path) await setFile(path);
}

async function setFile(path) {
  clearError();
  filePath = path;
  preflight = null;
  $("file-name").textContent = path.split(/[\\/]/).pop();
  $("file-card").classList.remove("hidden");
  dz.classList.add("hidden");
  // size comes with the preflight call; show the path immediately
  $("file-size").textContent = path;
}

/* ---------- step 2: review ---------- */
$("btn-preflight").addEventListener("click", async () => {
  clearError();
  $("btn-preflight").disabled = true;
  $("btn-preflight").textContent = "Analyzing…";
  try {
    preflight = await invoke("run_preflight", { path: filePath });
    renderPreflight();
    renderTargets();
    show("screen-review");
  } catch (err) {
    showError(String(err));
  } finally {
    $("btn-preflight").disabled = false;
    $("btn-preflight").textContent = "Analyze manuscript";
  }
});

const SEVERITY = {
  info: ["badge info", "I'll do this"],
  watch: ["badge watch", "worth a look"],
  action: ["badge action", "action suggested"],
};

function renderPreflight() {
  const f = preflight.findings ?? [];
  const forecast = $("forecast");
  const level = preflight.forecast ?? "medium";
  forecast.textContent = `${level} forecast`;
  forecast.className = `forecast ${level}`;
  $("forecast-explainer").textContent =
    level === "low"
      ? "Straightforward manuscript — most of it converts automatically."
      : level === "medium"
        ? "Some areas need a spot check after conversion — the report will say exactly which."
        : "Complex manuscript — read the pre-flight notes below, then review the conversion report when it's done.";

  const box = $("findings");
  box.innerHTML = "";
  if (f.length === 0) {
    box.innerHTML = `<div class="finding-empty">Nothing notable — clean manuscript.</div>`;
    return;
  }
  for (const item of f) {
    const [cls, label] = SEVERITY[item.severity] ?? ["badge info", item.severity];
    const div = document.createElement("div");
    div.className = "finding";
    div.innerHTML = `
      <div class="finding-head">
        <b>${esc(item.messageKey)}</b>
        <span class="${cls}">${label}</span>
        ${item.count ? `<span style="color:var(--muted);font-size:12.5px">× ${item.count}</span>` : ""}
      </div>
      <div class="will">${esc(item.willDo ?? "")}</div>
      ${item.canDo ? `<div class="can"><b>In Word:</b> ${esc(item.canDo)}</div>` : ""}`;
    box.appendChild(div);
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function renderTargets() {
  const grid = $("targets");
  grid.innerHTML = "";
  for (const t of TARGETS) {
    const btn = document.createElement("button");
    btn.className = "target";
    btn.type = "button";
    btn.innerHTML = `
      <div class="t-name">${esc(t.name)}</div>
      <div class="t-pub">${esc(t.pub)}</div>
      <div class="t-meta">
        <span class="t-chip ${t.bundled ? "bundled" : "byo"}">${t.bundled ? "class bundled" : "bring-your-own class"}</span>
        <span class="t-chip">${t.engine}</span>
        ${t.verifiedVersion ? `<span class="t-chip" title="verified against the official sample">template v${esc(String(t.verifiedVersion))} · ${esc(String(t.verifiedAt ?? ""))}</span>` : ""}
      </div>`;
    btn.addEventListener("click", () => {
      selectedTarget = t;
      document.querySelectorAll(".target").forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      $("target-note").textContent = t.note;
      $("btn-convert").disabled = false;
    });
    grid.appendChild(btn);
  }
}

/* ---------- step 3: convert ---------- */
$("btn-back-open").addEventListener("click", () => show("screen-open"));
$("btn-add-template").addEventListener("click", addTemplate);

$("btn-convert").addEventListener("click", async () => {
  if (!selectedTarget || !filePath) return;
  clearError();
  const wantPdf = $("opt-pdf").checked;
  $("spin-convert").classList.remove("hidden");
  $("spin-convert").querySelector("span").textContent = wantPdf
    ? "Converting offline · building the PDF preview (first build can take a minute)…"
    : "Converting offline…";
  $("btn-convert").disabled = true;
  try {
    const home = await invoke("home_dir");
    const base = filePath.split(/[\\/]/).pop().replace(/\.docx$/i, "");
    const outDir = `${home}/OmniTeX-Output/${base}-${selectedTarget.id}`;
    const report = await invoke("run_convert", {
      path: filePath,
      target: selectedTarget.id,
      outDir,
      zip: true,
      createPdf: wantPdf,
    });
    lastOutDir = report.outDir ?? outDir;
    lastZipPath = report.zipPath ?? null;
    // "Open report" shows the human-readable HTML; the machine JSON is at
    // reportJsonPath (Phase 5 item 29)
    lastReportPath = report.reportPath ?? `${outDir}/project/conversion-report.html`;
    renderResult(report);
    show("screen-result");
  } catch (err) {
    showError(String(err));
  } finally {
    $("spin-convert").classList.add("hidden");
    $("spin-convert").querySelector("span").textContent = "Converting offline…";
    $("btn-convert").disabled = false;
  }
});

function confClass(c) {
  if (c >= 0.8) return "conf hi";
  if (c >= 0.5) return "conf md";
  return "conf lo";
}

function renderResult(r) {
  const stats = r.stats ?? {};
  const items = [
    [stats.citationItems ?? 0, "citation records", "ok"],
    [stats.placeholders ?? 0, "placeholders", (stats.placeholders ?? 0) > 0 ? "warn" : "ok"],
    [Object.keys(r.citations ?? {}).length ? r.citations.filter((c) => c.edited).length : 0, "edited citations", (r.citations ?? []).some((c) => c.edited) ? "warn" : "ok"],
    [(r.lintFindings ?? []).length, "lint findings", (r.lintFindings ?? []).length > 0 ? "warn" : "ok"],
  ];
  $("stats").innerHTML = items
    .map(([n, l, cls]) => `<div class="stat ${cls}"><div class="n">${n}</div><div class="l">${l}</div></div>`)
    .join("");

  const cites = r.citations ?? [];
  const box = $("citations-box");
  if (cites.length > 0) {
    box.classList.remove("hidden");
    $("cite-table").innerHTML = `
      <tr><th>Cite key</th><th>Family</th><th>Confidence</th><th>Edited</th><th>Title</th></tr>
      ${cites.slice(0, 50).map((c) => `
        <tr>
          <td><code>${esc(c.key)}</code></td>
          <td>${esc(c.family)}</td>
          <td><span class="${confClass(c.confidence)}">${Math.round(c.confidence * 100)}%</span></td>
          <td>${c.edited ? "⚠ yes" : "no"}</td>
          <td>${esc((c.title ?? "").slice(0, 70))}</td>
        </tr>`).join("")}
      ${cites.length > 50 ? `<tr><td colspan="5" style="color:var(--muted)">… ${cites.length - 50} more in conversion-report.json</td></tr>` : ""}
    `;
  } else {
    box.classList.add("hidden");
  }
  renderPdf(r);
}

function renderPdf(r) {
  const box = $("pdf-result");
  const pdf = r.pdf ?? null;
  box.classList.remove("hidden");
  if (!pdf) {
    box.innerHTML = `<div class="pdf-line skip">PDF preview not attempted.</div>`;
    return;
  }
  if (pdf.ok) {
    const name = String(pdf.path ?? "main.pdf").split(/[\\/]/).pop();
    box.innerHTML = `
      <div class="pdf-line ok"><b>PDF preview created</b> — ${esc(name)} (${fmtBytes(pdf.bytes ?? 0)}) with the bundled ${esc(pdf.engine ?? "")} engine, saved into project/.</div>
      <button class="btn ghost" id="btn-open-pdf">Open PDF</button>`;
    $("btn-open-pdf").addEventListener("click", () => pdf.path && invoke("reveal_path", { path: pdf.path }));
  } else if (!pdf.attempted) {
    box.innerHTML = `<div class="pdf-line skip">${esc(pdf.message ?? "")}</div>`;
  } else {
    box.innerHTML = `
      <div class="pdf-line fail"><b>PDF preview failed</b> — ${esc(pdf.message ?? "")}</div>
      <details class="pdf-log"><summary>Engine log (tail)</summary><pre>${esc(pdf.logTail ?? "")}</pre></details>`;
  }
}

$("btn-open-folder").addEventListener("click", () => lastOutDir && invoke("reveal_path", { path: lastOutDir }));
$("btn-open-report").addEventListener("click", () => lastReportPath && invoke("reveal_path", { path: lastReportPath }));
$("btn-overleaf").addEventListener("click", () => $("overleaf-help").classList.toggle("hidden"));
$("btn-again").addEventListener("click", () => {
  filePath = null; preflight = null; selectedTarget = null;
  $("file-card").classList.add("hidden");
  dz.classList.remove("hidden");
  $("target-note").textContent = "";
  $("btn-convert").disabled = true;
  $("overleaf-help").classList.add("hidden");
  show("screen-open");
});

$("lnk-repo").addEventListener("click", (e) => {
  e.preventDefault();
  invoke("reveal_path", { path: "https://github.com/waleedmandour/omnitex" });
});

/* ---------- about & citation ---------- */
$("lnk-about").addEventListener("click", (e) => {
  e.preventDefault();
  $("about-modal").classList.remove("hidden");
});
$("btn-about-close").addEventListener("click", () => $("about-modal").classList.add("hidden"));
$("about-modal").addEventListener("click", (e) => {
  if (e.target === $("about-modal")) $("about-modal").classList.add("hidden");
});
$("btn-copy-citation").addEventListener("click", async () => {
  const text = "Waleed Mandour. (2026). OmniTeX: Word (.docx) to submission-ready LaTeX (Version v0.1.0) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.25427037";
  try {
    await navigator.clipboard.writeText(text);
    $("copy-note").classList.remove("hidden");
    setTimeout(() => $("copy-note").classList.add("hidden"), 1600);
  } catch {
    // clipboard may be unavailable — the citation stays visible for manual copy
  }
});

/* app version from the shell */
(async () => {
  try {
    const v = window.__TAURI__.app.getVersion();
    const version = typeof v === "string" ? v : await v;
    $("app-version").textContent = version;
    $("about-version").textContent = `v${version}`;
  } catch { /* keep the static labels */ }
})();

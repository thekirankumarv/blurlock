"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const COLORS = ["#3ddc97", "#ff6b6b", "#4dabf7", "#ffd43b", "#b197fc", "#ff8cc6", "#63e6be", "#ffa94d"];
const DEFAULT_EFFECT = { mode: "blur", strength: 60, color: "#000000", secure: true, margin: 8, feather: 4 };
const QUALITY_NAMES = { fast: "Fast", balanced: "Balanced", best: "Best" };

const state = {
  session: null,
  frame: 0,
  view: "edit",
  tool: "select",
  subtract: false,
  brush: 0.02,
  objects: [],
  active: null,
  edits: new Map(),
  masks: new Map(),
  frames: new Map(),
  image: null,
  preview: null,
  ready: false,
  playing: false,
  busy: false,
  effect: loadEffect(),
  engine: null,
  pointer: null,
  drag: null,
};

const view = { s: 1, x: 0, y: 0 };
const canvas = $("#canvas");
const ctx = canvas.getContext("2d");
const tint = document.createElement("canvas");
const tintCtx = tint.getContext("2d");

function loadEffect() {
  try {
    return { ...DEFAULT_EFFECT, ...JSON.parse(localStorage.getItem("blurlock.effect") || "{}") };
  } catch {
    return { ...DEFAULT_EFFECT };
  }
}

function saveEffect() {
  try {
    localStorage.setItem("blurlock.effect", JSON.stringify(state.effect));
  } catch {}
}

function effectPayload() {
  const e = state.effect;
  return { mode: e.mode, strength: e.strength, color: e.color, secure: e.secure, margin: e.margin * 0.0005, feather: e.feather * 0.0005 };
}

async function request(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = (await res.json()).detail || detail;
    } catch {}
    throw Object.assign(new Error(typeof detail === "string" ? detail : "Request failed"), { status: res.status });
  }
  return res;
}

const getJSON = async (url, options) => (await request(url, options)).json();
const postJSON = (url, body) => getJSON(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const sessionUrl = (path) => `/api/s/${state.session.id}${path}`;

function toast(message, ok = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("ok", ok);
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), ok ? 2600 : 5000);
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = (seconds % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

function formatEta(seconds) {
  if (!isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  return `${Math.ceil(seconds / 60)} min left`;
}

async function pollJob(onProgress) {
  for (;;) {
    const job = await getJSON("/api/job");
    onProgress?.(job);
    if (!job.running) {
      if (job.error) throw new Error(job.error);
      return job.result;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

function dialog({ title, text = "", progress = null, actions = [] }) {
  $("#overlay").hidden = false;
  $("#dlgTitle").textContent = title;
  $("#dlgText").textContent = text;
  const bar = $("#dlgProgress");
  bar.hidden = progress === null;
  bar.classList.toggle("indeterminate", progress === "busy");
  bar.firstElementChild.style.width = typeof progress === "number" ? `${Math.round(progress * 100)}%` : "";
  const box = $("#dlgActions");
  box.replaceChildren(
    ...actions.map(({ label, primary, run }) => {
      const b = document.createElement("button");
      b.className = `btn ${primary ? "primary" : "ghost"}`;
      b.textContent = label;
      b.onclick = run;
      return b;
    })
  );
}

const closeDialog = () => ($("#overlay").hidden = true);


const QUALITY_INFO = {
  fast: "Smallest model. Best for older computers.",
  balanced: "Sharper edges, steadier tracking.",
  best: "Most accurate. Needs a strong GPU.",
};
const ICON_TRASH = `<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;
const mb = (bytes) => `${Math.round(bytes / 1e6)} MB`;
let engineTimer;

async function refreshEngine() {
  clearTimeout(engineTimer);
  try {
    const { engine } = await getJSON("/api/status");
    state.engine = engine;
    const model = engine.models[engine.quality];
    const root = $("#engine");
    let text = `${engine.device} · ${QUALITY_NAMES[engine.quality]}`;
    let tone = "ready";
    if (engine.status === "downloading") (text = `Downloading AI model · ${Math.round(engine.progress * 100)}%`), (tone = "working");
    else if (engine.status === "loading" || engine.status === "idle") (text = "Loading AI…"), (tone = "working");
    else if (engine.status === "paused") (text = model.state === "partial" ? `Download paused · ${Math.round((model.bytes / model.size) * 100)}%` : `Download AI model · ${mb(model.size)}`), (tone = "");
    else if (engine.status === "error") (text = "AI failed to load · retry"), (tone = "error");
    root.className = `engine ${tone}`;
    $("#engineText").textContent = text;
    renderQualityRows(engine);
    const busy = engine.status === "downloading" || engine.status === "loading" || engine.status === "idle";
    if (busy || !$("#qualityMenu").hidden) engineTimer = setTimeout(refreshEngine, 700);
  } catch {
    $("#engineText").textContent = "BlurLock is not running";
    $("#engine").className = "engine error";
    engineTimer = setTimeout(refreshEngine, 2000);
  }
}

function renderQualityRows(engine) {
  const rows = Object.entries(engine.models).map(([quality, m]) => {
    const active = quality === engine.quality;
    const downloading = active && engine.status === "downloading";
    const row = document.createElement("div");
    row.className = `q-row${active ? " on" : ""}`;
    const pct = Math.round(((downloading ? engine.progress * m.size : m.bytes) / m.size) * 100);
    let meta = `<div class="q-meta">${mb(m.size)} · not downloaded</div>`;
    if (m.state === "downloaded") meta = `<div class="q-meta ok">Downloaded · ${mb(m.bytes)}</div>`;
    else if (downloading || m.state === "partial") {
      meta = `<div class="q-meta"><span class="q-bar"><i style="width:${pct}%"></i></span>${pct}% of ${mb(m.size)}${downloading ? "" : " · paused"}</div>`;
    }
    row.innerHTML = `<button class="q-main" role="menuitemradio" aria-checked="${active}"><b>${QUALITY_NAMES[quality]}</b><span>${QUALITY_INFO[quality]}</span>${meta}</button><div class="q-actions"></div>`;
    row.querySelector(".q-main").onclick = () => chooseQuality(quality);
    const actions = row.querySelector(".q-actions");
    const add = (label, title, run, cls = "") => {
      const b = document.createElement("button");
      b.innerHTML = label;
      b.title = title;
      b.className = cls;
      b.onclick = (e) => (e.stopPropagation(), run(b));
      actions.append(b);
    };
    if (downloading) add("Pause", "Pause download", () => modelAction("/api/model/pause", "POST"));
    else if (m.state === "partial") add("Resume", "Resume download", () => (active ? modelAction("/api/model/resume", "POST") : chooseQuality(quality)));
    else if (m.state === "missing") add("Download", "Download this model", () => chooseQuality(quality));
    if (m.state !== "missing" || downloading) {
      add(ICON_TRASH, m.state === "downloaded" ? "Delete model to free space" : "Cancel and delete download", confirmDelete(quality), "danger");
    }
    return row;
  });
  $("#qualityRows").replaceChildren(...rows);
}

function confirmDelete(quality) {
  return (button) => {
    if (!button.classList.contains("confirm")) {
      button.classList.add("confirm");
      button.textContent = "Delete?";
      clearTimeout(engineTimer);
      setTimeout(refreshEngine, 3000);
      return;
    }
    modelAction(`/api/model/${quality}`, "DELETE");
  };
}

async function modelAction(url, method) {
  try {
    await request(url, { method });
  } catch (err) {
    toast(err.message);
  }
  refreshEngine();
}

$("#enginePill").onclick = (e) => {
  e.stopPropagation();
  if (state.engine?.status === "error") return chooseQuality(state.engine.quality);
  const menu = $("#qualityMenu");
  menu.hidden = !menu.hidden;
  $("#enginePill").setAttribute("aria-expanded", !menu.hidden);
  if (!menu.hidden) refreshEngine();
};
$("#qualityMenu").addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => ($("#qualityMenu").hidden = true));

async function chooseQuality(quality) {
  try {
    await request(`/api/quality/${quality}`, { method: "POST" });
  } catch (err) {
    toast(err.message);
  }
  refreshEngine();
}


const drop = $("#drop");
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => (e.preventDefault(), drop.classList.add("over"))));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
});
$("#fileInput").onchange = (e) => e.target.files[0] && openFile(e.target.files[0]);
$("#newBtn").onclick = () => {
  stop();
  state.session = null;
  $("#editor").hidden = true;
  $("#landing").hidden = false;
  $("#newBtn").hidden = $("#exportBtn").hidden = true;
  $("#fileInfo").textContent = "";
  $("#fileInput").value = "";
};

async function openFile(file) {
  const isVideo = file.type.startsWith("video") || /\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(file.name);
  dialog({ title: `Opening ${file.name}`, text: "Reading file…", progress: "busy" });
  try {
    const form = new FormData();
    form.append("file", file);
    await request("/api/open", { method: "POST", body: form });
    const session = await pollJob((job) => {
      if (isVideo && job.progress > 0) dialog({ title: `Opening ${file.name}`, text: "Preparing frames for tracking…", progress: job.progress });
    });
    closeDialog();
    await enterEditor(session);
  } catch (err) {
    closeDialog();
    toast(err.message);
  }
}

async function enterEditor(session) {
  state.session = session;
  state.frame = 0;
  state.edits.clear();
  state.masks.clear();
  state.frames.clear();
  state.preview = null;
  state.objects = Object.keys(session.keys).map(Number);
  if (!state.objects.length) state.objects = [1];
  state.active = state.objects[0];
  setView("edit");
  $("#landing").hidden = true;
  $("#editor").hidden = false;
  $("#newBtn").hidden = $("#exportBtn").hidden = false;
  $("#timeline").hidden = session.kind !== "video";
  const dims = `${session.width}×${session.height}`;
  const extra = session.kind === "video" ? ` · ${formatTime(session.frames / session.fps)} · ${session.frames} frames` : "";
  state.exportName = `${session.name.replace(/\.[^.]+$/, "")}-blurlock`;
  $("#exportName").value = state.exportName;
  $("#fileInfo").textContent = `${dims}${extra}`;
  $("#timeTotal").textContent = formatTime(session.frames / session.fps);
  resize();
  fitView();
  await showFrame(0);
  renderAll();
  maybeFirstTour();
}


function loadFrame(i) {
  let p = state.frames.get(i);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load frame"));
      img.src = sessionUrl(`/frame/${i}.jpg`);
    });
    state.frames.set(i, p);
    if (state.frames.size > 90) state.frames.delete(state.frames.keys().next().value);
  }
  return p;
}

function hasMasks(obj) {
  const s = state.session;
  return s.tracked.includes(obj) || (s.keys[obj] || []).length > 0;
}

async function loadMask(obj, i) {
  const key = `${obj}:${i}`;
  if (state.masks.has(key)) return state.masks.get(key);
  let mask = null;
  if (hasMasks(obj)) {
    const res = await fetch(sessionUrl(`/mask/${obj}/${i}.png?v=${maskVersion}`));
    if (res.ok) mask = await createImageBitmap(await res.blob());
  }
  state.masks.set(key, mask);
  if (state.masks.size > 600) state.masks.delete(state.masks.keys().next().value);
  return mask;
}

let maskVersion = 0;
let showToken = 0;

async function showFrame(i, { quiet = false } = {}) {
  const token = ++showToken;
  i = Math.max(0, Math.min(state.session.frames - 1, i));
  state.frame = i;
  state.ready = false;
  updateTime();
  drawTimeline();
  const [img] = await Promise.all([loadFrame(i), ...state.objects.map((o) => loadMask(o, i))]);
  if (token !== showToken) return false;
  state.image = img;
  if (state.view === "preview") await loadPreview(quiet);
  if (token !== showToken) return false;
  state.ready = true;
  draw();
  updateHint();
  if (!state.playing) {
    loadFrame(i + 1).catch(() => {});
  }
  return true;
}

let previewToken = 0;

async function loadPreview(quiet) {
  const token = ++previewToken;
  const sig = JSON.stringify([state.frame, effectPayload(), maskVersion]);
  if (state.preview?.sig === sig) return;
  const timer = quiet ? null : setTimeout(() => setBusy("Rendering preview…"), 250);
  try {
    await flushCommits();
    const res = await request(sessionUrl(`/preview/${state.frame}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(effectPayload()),
    });
    const bmp = await createImageBitmap(await res.blob());
    if (token === previewToken) state.preview = { sig, bmp };
  } catch (err) {
    toast(err.message);
  } finally {
    clearTimeout(timer);
    if (!quiet) setBusy(null);
  }
}

function setBusy(text) {
  $("#busy").hidden = !text;
  if (text) $("#busyText").textContent = text;
}


const editKey = (obj = state.active, frame = state.frame) => `${obj}:${frame}`;

function currentEdit(create = false) {
  const key = editKey();
  let edit = state.edits.get(key);
  if (!edit && create) {
    const base = state.masks.get(key) || null;
    edit = { obj: state.active, frame: state.frame, base, actions: [], redo: [], ai: null, aiSig: null, out: null, seq: 0 };
    state.edits.set(key, edit);
  }
  return edit;
}

function activeActions(edit) {
  const cut = edit.actions.map((a) => a.t).lastIndexOf("clear");
  return { cleared: cut >= 0, list: edit.actions.slice(cut + 1) };
}

function maskCanvas() {
  const c = document.createElement("canvas");
  c.width = state.session.pw;
  c.height = state.session.ph;
  return c;
}

function compose(edit) {
  const { cleared, list } = activeActions(edit);
  const prompts = list.filter((a) => a.t === "pt" || a.t === "box");
  const source = prompts.length ? edit.ai : cleared ? null : edit.base;
  edit.out ||= maskCanvas();
  const c = edit.out.getContext("2d");
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, edit.out.width, edit.out.height);
  if (source) c.drawImage(source, 0, 0);
  c.lineCap = c.lineJoin = "round";
  c.strokeStyle = c.fillStyle = "#fff";
  for (const a of list) {
    if (a.t !== "stroke") continue;
    c.globalCompositeOperation = a.add ? "source-over" : "destination-out";
    c.lineWidth = a.size;
    c.beginPath();
    a.pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (a.pts.length === 1) c.lineTo(a.pts[0][0] + 0.01, a.pts[0][1]);
    c.stroke();
  }
  c.globalCompositeOperation = "source-over";
}

async function refresh(edit) {
  const { cleared, list } = activeActions(edit);
  const points = list.filter((a) => a.t === "pt").map((a) => [a.x, a.y, a.l]);
  const box = list.filter((a) => a.t === "box").pop();
  const useBase = !cleared && edit.base;
  const sig = JSON.stringify([points, box, !!useBase]);
  if ((points.length || box) && sig !== edit.aiSig) {
    const seq = ++edit.seq;
    const timer = setTimeout(() => setBusy(state.engine?.status === "ready" ? "Selecting…" : "Loading AI model… (first time takes a moment)"), 200);
    try {
      const form = new FormData();
      form.append("prompt", JSON.stringify({ frame: edit.frame, points, box: box ? [box.x0, box.y0, box.x1, box.y1] : null }));
      if (useBase) form.append("base", await canvasBlob(toCanvas(edit.base)), "base.png");
      const res = await request(sessionUrl("/segment"), { method: "POST", body: form });
      const bmp = await createImageBitmap(await res.blob());
      if (seq !== edit.seq) return;
      edit.ai = bmp;
      edit.aiSig = sig;
      if (state.engine?.status !== "ready") refreshEngine();
    } catch (err) {
      toast(err.message);
      return;
    } finally {
      clearTimeout(timer);
      setBusy(null);
    }
  }
  compose(edit);
  draw();
  scheduleCommit(edit);
}

function toCanvas(src) {
  if (src instanceof HTMLCanvasElement) return src;
  const c = maskCanvas();
  c.getContext("2d").drawImage(src, 0, 0);
  return c;
}

const canvasBlob = (c) => new Promise((r) => c.toBlob(r, "image/png"));

const pendingCommits = new Map();

function scheduleCommit(edit) {
  const key = `${edit.obj}:${edit.frame}`;
  clearTimeout(pendingCommits.get(key)?.timer);
  const entry = { edit, timer: setTimeout(() => commit(key), 350) };
  pendingCommits.set(key, entry);
}

async function commit(key) {
  const entry = pendingCommits.get(key);
  if (!entry) return;
  pendingCommits.delete(key);
  clearTimeout(entry.timer);
  const { edit } = entry;
  const { cleared, list } = activeActions(edit);
  const untouched = !list.length && !cleared;
  try {
    const source = untouched ? edit.base && toCanvas(edit.base) : edit.out;
    const body = source ? await canvasBlob(source) : null;
    state.session = await getJSON(sessionUrl(`/key/${edit.obj}/${edit.frame}`), { method: "PUT", body });
    if (source) state.masks.set(key, source);
    else state.masks.delete(key);
    state.preview = null;
    renderAll();
  } catch (err) {
    toast(err.message);
  }
}

async function flushCommits() {
  await Promise.all([...pendingCommits.keys()].map(commit));
}

function act(action) {
  if (!state.ready || state.playing || state.busy) return;
  if (state.view !== "edit") setView("edit");
  const edit = currentEdit(true);
  edit.actions.push(action);
  edit.redo = [];
  refresh(edit);
}

function undo() {
  const edit = currentEdit();
  if (!edit?.actions.length) return;
  edit.redo.push(edit.actions.pop());
  refresh(edit);
}

function redo() {
  const edit = currentEdit();
  if (!edit?.redo.length) return;
  edit.actions.push(edit.redo.pop());
  refresh(edit);
}


const colorOf = (obj) => COLORS[(obj - 1) % COLORS.length];

function addObject() {
  const id = Math.max(0, ...state.objects) + 1;
  state.objects.push(id);
  state.active = id;
  setTool("select");
  renderAll();
  draw();
}

async function deleteObject(obj) {
  try {
    state.session = await getJSON(sessionUrl(`/object/${obj}`), { method: "DELETE" });
  } catch (err) {
    return toast(err.message);
  }
  [...state.edits.keys(), ...state.masks.keys()].forEach((k) => {
    if (k.startsWith(`${obj}:`)) state.edits.delete(k), state.masks.delete(k);
  });
  state.objects = state.objects.filter((o) => o !== obj);
  if (!state.objects.length) state.objects = [Math.max(obj, 0) + 1];
  if (!state.objects.includes(state.active)) state.active = state.objects[0];
  state.preview = null;
  renderAll();
  showFrame(state.frame);
}

function renderObjects() {
  const list = $("#objects");
  list.replaceChildren(
    ...state.objects.map((obj, n) => {
      const li = document.createElement("li");
      li.className = obj === state.active ? "on" : "";
      li.style.setProperty("--c", colorOf(obj));
      const keys = (state.session.keys[obj] || []).length;
      const meta = state.session.tracked.includes(obj) && !state.session.needsTracking ? "tracked" : keys ? `${keys} key${keys > 1 ? "s" : ""}` : "empty";
      li.innerHTML = `<span class="chip"></span><span class="name">Object ${n + 1}</span><span class="meta">${state.session.kind === "video" ? meta : keys ? "" : "empty"}</span>
        <button class="del" title="Delete object"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>`;
      li.onclick = () => {
        state.active = obj;
        renderAll();
        draw();
      };
      li.querySelector(".del").onclick = (e) => {
        e.stopPropagation();
        deleteObject(obj);
      };
      return li;
    })
  );
}


function renderEffect() {
  const e = state.effect;
  $$("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === e.mode));
  $("#strengthField").hidden = e.mode === "solid";
  $("#colorField").hidden = e.mode !== "solid";
  $("#secureWarn").hidden = e.secure || e.mode === "solid";
  $("#strength").value = e.strength;
  $("#margin").value = e.margin;
  $("#feather").value = e.feather;
  $("#secure").checked = e.secure;
  const long = state.session ? Math.max(state.session.width, state.session.height) : 1920;
  $("#strengthOut").textContent = e.strength < 30 ? "Light" : e.strength < 70 ? "Medium" : "Strong";
  $("#marginOut").textContent = `${Math.round(e.margin * 0.0005 * long)} px`;
  $("#featherOut").textContent = `${Math.round(e.feather * 0.0005 * long)} px`;
  $$("#swatches [data-color]").forEach((b) => b.classList.toggle("on", b.dataset.color === e.color));
  $("#swatches .custom").classList.toggle("on", !$$("#swatches [data-color]").some((b) => b.dataset.color === e.color));
  $("#customColor").value = e.color;
  $$(".panel input[type=range]").forEach((r) => r.style.setProperty("--p", `${((r.value - r.min) / (r.max - r.min)) * 100}%`));
}

function setEffect(patch) {
  Object.assign(state.effect, patch);
  saveEffect();
  renderEffect();
  if (state.view === "preview") schedulePreview();
}

let previewTimer;
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    await loadPreview(false);
    draw();
  }, 120);
}

$$("#modeSeg button").forEach((b) => (b.onclick = () => setEffect({ mode: b.dataset.mode })));
$("#strength").oninput = (e) => setEffect({ strength: +e.target.value });
$("#margin").oninput = (e) => setEffect({ margin: +e.target.value });
$("#feather").oninput = (e) => setEffect({ feather: +e.target.value });
$("#secure").onchange = (e) => setEffect({ secure: e.target.checked });
$$("#swatches [data-color]").forEach((b) => (b.onclick = () => setEffect({ color: b.dataset.color })));
$("#customColor").oninput = (e) => setEffect({ color: e.target.value });


function setView(v) {
  state.view = v;
  $$("#viewSeg button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
  if (state.session && v === "preview") {
    loadPreview(false).then(draw);
  }
  draw();
  updateHint();
}

$$("#viewSeg button").forEach((b) => (b.onclick = () => setView(b.dataset.view)));

function setTool(tool) {
  state.tool = tool;
  $$(".tool[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === tool));
  const opts = $("#toolOpts");
  if (tool === "select") {
    opts.innerHTML = `<div class="seg"><button data-sub="0">Add</button><button data-sub="1">Remove</button></div><span>or hold <span class="kbd">Alt</span> to remove</span>`;
    opts.querySelectorAll("[data-sub]").forEach((b) => {
      b.classList.toggle("on", +b.dataset.sub === +state.subtract);
      b.onclick = () => ((state.subtract = !!+b.dataset.sub), setTool("select"));
    });
  } else if (tool === "brush" || tool === "eraser") {
    opts.innerHTML = `<span>Size</span><input type="range" id="brushSize" min="2" max="120" step="1"><span class="kbd">[</span><span class="kbd">]</span>`;
    const r = opts.querySelector("#brushSize");
    r.value = Math.round(state.brush * 1000);
    r.style.setProperty("--p", `${((r.value - 2) / 118) * 100}%`);
    r.oninput = () => {
      state.brush = r.value / 1000;
      r.style.setProperty("--p", `${((r.value - 2) / 118) * 100}%`);
      draw();
    };
  } else {
    opts.innerHTML = `<span>Drag a box around what you want to hide</span>`;
  }
  canvas.style.cursor = tool === "brush" || tool === "eraser" ? "none" : "crosshair";
  updateHint();
}

$$(".tool[data-tool]").forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$("#undoBtn").onclick = undo;
$("#redoBtn").onclick = redo;
$("#clearBtn").onclick = () => act({ t: "clear" });
$("#addObj").onclick = addObject;


function resize() {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  drawTimeline();
  draw();
}

function viewport() {
  const r = canvas.getBoundingClientRect();
  return { x0: 20, x1: r.width - 20, y0: 60, y1: r.height - 52 };
}

function fitScale() {
  const v = viewport();
  return Math.max(0.05, Math.min((v.x1 - v.x0) / state.session.pw, (v.y1 - v.y0) / state.session.ph));
}

function clampAxis(pos, size, start, end) {
  if (size <= end - start) return start + (end - start - size) / 2;
  return Math.min(start, Math.max(end - size, pos));
}

function settleView() {
  const v = viewport();
  view.x = clampAxis(view.x, state.session.pw * view.s, v.x0, v.x1);
  view.y = clampAxis(view.y, state.session.ph * view.s, v.y0, v.y1);
  $("#zoomLabel").textContent = `${Math.round((view.s * state.session.pw * 100) / state.session.width)}%`;
  draw();
}

function fitView() {
  if (!state.session) return;
  view.s = fitScale();
  settleView();
}

function zoomAt(factor, cx, cy) {
  const s = Math.min(40, Math.max(fitScale(), view.s * factor));
  view.x = cx - ((cx - view.x) * s) / view.s;
  view.y = cy - ((cy - view.y) * s) / view.s;
  view.s = s;
  settleView();
}

function drawTinted(mask, color, alpha) {
  if (tint.width !== mask.width || tint.height !== mask.height) {
    tint.width = mask.width;
    tint.height = mask.height;
  }
  tintCtx.globalCompositeOperation = "source-over";
  tintCtx.clearRect(0, 0, tint.width, tint.height);
  tintCtx.drawImage(mask, 0, 0);
  tintCtx.globalCompositeOperation = "source-in";
  tintCtx.fillStyle = color;
  tintCtx.fillRect(0, 0, tint.width, tint.height);
  ctx.globalAlpha = alpha;
  ctx.drawImage(tint, 0, 0);
  ctx.globalAlpha = 1;
}

function maskFor(obj) {
  const edit = state.edits.get(editKey(obj));
  return edit?.out || state.masks.get(editKey(obj)) || null;
}

function draw() {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!state.session || !state.image) return;
  ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.x, dpr * view.y);
  ctx.imageSmoothingEnabled = view.s < 2;
  const s = state.session;
  if (state.view === "preview" && state.preview) {
    ctx.drawImage(state.preview.bmp, 0, 0, s.pw, s.ph);
  } else {
    ctx.drawImage(state.image, 0, 0, s.pw, s.ph);
  }
  if (state.view === "edit") {
    for (const obj of state.objects) {
      const m = maskFor(obj);
      if (m) drawTinted(m, colorOf(obj), obj === state.active ? 0.55 : 0.42);
    }
    drawPrompts();
  }
  drawCursor(dpr);
}

function drawPrompts() {
  const edit = currentEdit();
  const px = 1 / view.s;
  const boxes = edit ? activeActions(edit).list.filter((a) => a.t === "box") : [];
  const box = state.drag?.type === "box" ? state.drag.box : boxes.pop();
  if (box) {
    ctx.lineWidth = 2 * px;
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.strokeStyle = "#fff";
    ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    ctx.setLineDash([]);
  }
  if (!edit) return;
  for (const a of activeActions(edit).list) {
    if (a.t !== "pt") continue;
    ctx.beginPath();
    ctx.arc(a.x, a.y, 6 * px, 0, Math.PI * 2);
    ctx.fillStyle = a.l ? "#3ddc97" : "#ff6b6b";
    ctx.fill();
    ctx.lineWidth = 2 * px;
    ctx.strokeStyle = "#0c0d10";
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.6 * px;
    ctx.moveTo(a.x - 3 * px, a.y);
    ctx.lineTo(a.x + 3 * px, a.y);
    if (a.l) {
      ctx.moveTo(a.x, a.y - 3 * px);
      ctx.lineTo(a.x, a.y + 3 * px);
    }
    ctx.stroke();
  }
}

function brushSize() {
  return state.brush * Math.max(state.session.pw, state.session.ph);
}

function drawCursor(dpr) {
  if (!state.pointer || !(state.tool === "brush" || state.tool === "eraser")) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = (brushSize() * view.s) / 2;
  ctx.beginPath();
  ctx.arc(state.pointer.x, state.pointer.y, Math.max(2, r), 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(0,0,0,.6)";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(state.pointer.x, state.pointer.y, Math.max(2, r) - 1.5, 0, Math.PI * 2);
  ctx.strokeStyle = state.tool === "eraser" || state.pointer.alt ? "#ff6b6b" : "#fff";
  ctx.stroke();
}


function toImage(e) {
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left;
  const sy = e.clientY - r.top;
  return { sx, sy, x: (sx - view.x) / view.s, y: (sy - view.y) / view.s };
}

function clampToImage(p) {
  return { x: Math.max(0, Math.min(state.session.pw - 1, p.x)), y: Math.max(0, Math.min(state.session.ph - 1, p.y)) };
}

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

canvas.addEventListener("pointerdown", (e) => {
  if (!state.session) return;
  const p = toImage(e);
  if (e.button === 1) {
    state.drag = { type: "pan", sx: p.sx, sy: p.sy, vx: view.x, vy: view.y };
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  const inside = p.x >= 0 && p.y >= 0 && p.x < state.session.pw && p.y < state.session.ph;
  if (state.tool === "select") {
    if (!inside) return;
    const remove = e.button === 2 || e.altKey || state.subtract;
    act({ t: "pt", x: Math.round(p.x), y: Math.round(p.y), l: remove ? 0 : 1 });
  } else if (state.tool === "box" && e.button === 0) {
    const q = clampToImage(p);
    state.drag = { type: "box", from: q, box: { x0: q.x, y0: q.y, x1: q.x, y1: q.y } };
    canvas.setPointerCapture(e.pointerId);
  } else if ((state.tool === "brush" || state.tool === "eraser") && e.button !== 1) {
    if (!state.ready || state.playing) return;
    if (state.view !== "edit") setView("edit");
    const add = state.tool === "brush" && !e.altKey && e.button !== 2;
    const stroke = { t: "stroke", add, size: brushSize(), pts: [[p.x, p.y]] };
    const edit = currentEdit(true);
    edit.actions.push(stroke);
    edit.redo = [];
    state.drag = { type: "stroke", edit, stroke };
    canvas.setPointerCapture(e.pointerId);
    compose(edit);
    draw();
  }
});

canvas.addEventListener("pointermove", (e) => {
  if (!state.session) return;
  const p = toImage(e);
  state.pointer = { x: p.sx, y: p.sy, alt: e.altKey };
  const d = state.drag;
  if (d?.type === "pan") {
    view.x = d.vx + p.sx - d.sx;
    view.y = d.vy + p.sy - d.sy;
    return settleView();
  } else if (d?.type === "box") {
    const q = clampToImage(p);
    d.box = { x0: Math.min(d.from.x, q.x), y0: Math.min(d.from.y, q.y), x1: Math.max(d.from.x, q.x), y1: Math.max(d.from.y, q.y) };
  } else if (d?.type === "stroke") {
    d.stroke.pts.push([p.x, p.y]);
    compose(d.edit);
  }
  draw();
});

canvas.addEventListener("pointerleave", () => {
  state.pointer = null;
  draw();
});

canvas.addEventListener("pointerup", () => {
  const d = state.drag;
  state.drag = null;
  if (d?.type === "box") {
    const { x0, y0, x1, y1 } = d.box;
    if ((x1 - x0) * view.s > 6 && (y1 - y0) * view.s > 6) act({ t: "box", x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1) });
    else draw();
  } else if (d?.type === "stroke") {
    refresh(d.edit);
  }
});

canvas.addEventListener(
  "wheel",
  (e) => {
    if (!state.session) return;
    e.preventDefault();
    const p = toImage(e);
    const pinch = e.ctrlKey || e.metaKey;
    const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
    if (pinch || mouseWheel) {
      zoomAt(Math.exp(-e.deltaY * (pinch ? 0.01 : 0.0025)), p.sx, p.sy);
    } else if (view.s > fitScale()) {
      view.x -= e.deltaX;
      view.y -= e.deltaY;
      settleView();
    }
  },
  { passive: false }
);

$("#zoomIn").onclick = () => zoomAt(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2);
$("#zoomOut").onclick = () => zoomAt(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2);
$("#zoomFit").onclick = fitView;
window.addEventListener("resize", () => {
  resize();
  fitView();
});


const scrub = $("#scrub");
const scrubCanvas = $("#scrubCanvas");

function drawTimeline() {
  const s = state.session;
  if (!s || s.kind !== "video") return;
  const dpr = window.devicePixelRatio || 1;
  const w = scrub.clientWidth;
  const h = scrub.clientHeight;
  scrubCanvas.width = w * dpr;
  scrubCanvas.height = h * dpr;
  const c = scrubCanvas.getContext("2d");
  c.scale(dpr, dpr);
  const pad = 8;
  const span = w - pad * 2;
  const xOf = (f) => pad + (s.frames > 1 ? (f / (s.frames - 1)) * span : 0);
  const mid = h / 2;

  c.fillStyle = "#22262c";
  roundRect(c, pad, mid - 3, span, 6, 3);
  c.fill();

  if (s.tracked.length) {
    const end = s.dirtyFrom ?? s.frames - 1;
    c.fillStyle = "rgba(61,220,151,.55)";
    roundRect(c, pad, mid - 3, xOf(end) - pad, 6, 3);
    c.fill();
    if (s.dirtyFrom !== null) {
      c.fillStyle = "rgba(255,181,71,.45)";
      roundRect(c, xOf(s.dirtyFrom), mid - 3, w - pad - xOf(s.dirtyFrom), 6, 3);
      c.fill();
    }
  }

  c.fillStyle = "#ffb547";
  for (const f of s.flags) c.fillRect(xOf(f) - 1, mid - 12, 2, 5);

  for (const obj of state.objects) {
    for (const f of s.keys[obj] || []) {
      const x = xOf(f);
      c.save();
      c.translate(x, mid + 10);
      c.rotate(Math.PI / 4);
      c.fillStyle = colorOf(obj);
      c.fillRect(-3, -3, 6, 6);
      c.restore();
    }
  }

  const x = xOf(state.frame);
  c.fillStyle = "#fff";
  c.fillRect(x - 1, 4, 2, h - 8);
  c.beginPath();
  c.arc(x, mid, 6, 0, Math.PI * 2);
  c.fill();
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.roundRect(x, y, Math.max(0, w), h, r);
}

function frameAt(e) {
  const r = scrub.getBoundingClientRect();
  const t = Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16)));
  return Math.round(t * (state.session.frames - 1));
}

scrub.addEventListener("pointerdown", (e) => {
  stop();
  scrub.setPointerCapture(e.pointerId);
  scrub.dragging = true;
  showFrame(frameAt(e), { quiet: true });
});
scrub.addEventListener("pointermove", (e) => scrub.dragging && showFrame(frameAt(e), { quiet: true }));
scrub.addEventListener("pointerup", () => (scrub.dragging = false));

function updateTime() {
  if (state.session?.kind === "video") $("#timeNow").textContent = formatTime(state.frame / state.session.fps);
}


async function play() {
  const s = state.session;
  if (!s || s.kind !== "video" || state.playing) return;
  await flushCommits();
  state.playing = true;
  $("#timeline").classList.add("playing");
  if (state.frame >= s.frames - 1) state.frame = 0;
  let next = performance.now();
  while (state.playing && state.frame < s.frames - 1) {
    loadFrame(state.frame + 2).catch(() => {});
    const ok = await showFrame(state.frame + 1, { quiet: true });
    if (!ok) break;
    next += 1000 / s.fps;
    const wait = next - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    else next = performance.now();
  }
  stop();
}

function stop() {
  state.playing = false;
  $("#timeline").classList.remove("playing");
}

$("#playBtn").onclick = () => (state.playing ? stop() : play());


$("#trackBtn").onclick = track;

async function track() {
  stop();
  await flushCommits();
  const btn = $("#trackBtn");
  state.busy = true;
  renderAll();
  try {
    await request(sessionUrl("/track"), { method: "POST" });
    const started = Date.now();
    const session = await pollJob((job) => {
      const p = job.progress || 0;
      btn.querySelector(".fill").style.width = `${p * 100}%`;
      const eta = p > 0.02 ? ((Date.now() - started) / 1000) * (1 / p - 1) : NaN;
      const label = state.engine?.status === "ready" || p > 0 ? `Tracking ${Math.round(p * 100)}%` : "Loading AI…";
      btn.querySelector(".label").textContent = `${label}${eta ? ` · ${formatEta(eta)}` : ""}`;
      btn.title = formatEta(eta);
    });
    state.session = session;
    state.edits.clear();
    state.masks.clear();
    state.preview = null;
    maskVersion++;
    toast(session.flags.length ? `Tracked. ${session.flags.length} frames are worth a quick check.` : "Tracked every frame.", true);
  } catch (err) {
    toast(err.message);
  } finally {
    state.busy = false;
    btn.querySelector(".fill").style.width = "0";
    refreshEngine();
    renderAll();
    showFrame(state.frame);
  }
}

$("#reviewBtn").onclick = () => {
  const flags = state.session.flags;
  const next = flags.find((f) => f > state.frame) ?? flags[0];
  stop();
  showFrame(next);
};


$("#exportBtn").onclick = exportFile;

const nameInput = $("#exportName");
nameInput.addEventListener("input", () => (state.exportName = nameInput.value.trim() || state.exportName));
nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === "Escape") nameInput.blur();
});
nameInput.addEventListener("blur", () => (nameInput.value = state.exportName));

async function exportFile() {
  stop();
  await flushCommits();
  const s = state.session;
  const what = s.kind === "video" ? "video" : "photo";
  dialog({ title: `Exporting ${what}`, text: "Burning the effect into every pixel…", progress: "busy" });
  try {
    await postJSON(sessionUrl("/export"), effectPayload());
    const started = Date.now();
    const result = await pollJob((job) => {
      if (s.kind !== "video" || !job.progress) return;
      const eta = ((Date.now() - started) / 1000) * (1 / job.progress - 1);
      dialog({ title: `Exporting ${what}`, text: `Burning the effect into every frame… ${formatEta(eta)}`, progress: job.progress });
    });
    const url = sessionUrl(`/download?file=${encodeURIComponent(result.file)}&name=${encodeURIComponent(state.exportName)}`);
    const save = () => {
      const a = Object.assign(document.createElement("a"), { href: url, download: "" });
      document.body.append(a);
      a.click();
      a.remove();
    };
    save();
    dialog({
      title: "Export ready",
      text: `Saved to your Downloads folder as “${state.exportName}”. It's a new file with no metadata from the original.`,
      actions: [
        { label: "Download again", run: save },
        { label: "Done", primary: true, run: closeDialog },
      ],
    });
  } catch (err) {
    closeDialog();
    toast(err.message);
  }
}


function renderAll() {
  if (!state.session) return;
  const s = state.session;
  renderObjects();
  renderEffect();
  const anyKeys = Object.keys(s.keys).length > 0;
  const exportBtn = $("#exportBtn");
  exportBtn.disabled = state.busy || !anyKeys || s.needsTracking;
  exportBtn.title = !anyKeys ? "Select something to hide first" : s.needsTracking ? "Track the video first" : "";

  if (s.kind === "video") {
    const btn = $("#trackBtn");
    btn.disabled = state.busy || !anyKeys || !s.needsTracking;
    if (!state.busy) {
      btn.querySelector(".label").textContent = !s.needsTracking && anyKeys ? "Tracked ✓" : s.tracked.length ? "Re-track" : "Track";
    }
    const review = $("#reviewBtn");
    review.hidden = !s.flags.length || s.needsTracking;
    review.textContent = `${s.flags.length} to check`;
  }
  $$(".tool, #addObj, .objects button").forEach((b) => (b.disabled = state.busy));
  drawTimeline();
  updateHint();
}

function updateHint() {
  const s = state.session;
  const hint = $("#hint");
  if (!s) return (hint.innerHTML = "");
  const anyKeys = Object.keys(s.keys).length > 0;
  const edit = currentEdit();
  let text = "";
  if (state.busy) text = "Tracking every frame on your computer. You can keep adjusting the effect meanwhile.";
  else if (state.view === "preview") text = "This is exactly what the export will look like.";
  else if (state.tool === "brush" || state.tool === "eraser") text = `Paint to ${state.tool === "brush" ? "add to" : "remove from"} the selection · hold <b>Alt</b> to ${state.tool === "brush" ? "erase" : "paint"}`;
  else if (!anyKeys && !edit) text = "<b>Click</b> on what you want to hide. Add more clicks to grow it, <b>Alt-click</b> to remove parts.";
  else if (s.kind === "video" && s.needsTracking && anyKeys) text = s.tracked.length ? "Fixed a frame? Press <b>Re-track</b> to carry the fix through the video." : "Looks right? Press <b>Track</b> to follow it through the whole video.";
  else if (s.kind === "video") text = "Scrub through to check. Fix any frame with a click or the brush, then re-track.";
  else if (anyKeys) text = "Happy with it? Check <b>Preview</b>, then <b>Export</b>. Your original stays untouched.";
  hint.innerHTML = text;
}


document.addEventListener("keydown", (e) => {
  if (!state.session || e.target.matches("input:not([type=range]), textarea")) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    return e.shiftKey ? redo() : undo();
  }
  if (mod) return;
  const tools = { s: "select", v: "select", b: "box", p: "brush", e: "eraser" };
  const k = e.key.toLowerCase();
  if (tools[k]) return setTool(tools[k]);
  if (k === "n") return addObject();
  if (e.key === "Tab") {
    e.preventDefault();
    return setView(state.view === "edit" ? "preview" : "edit");
  }
  if (e.key === "[" || e.key === "]") {
    state.brush = Math.max(0.002, Math.min(0.12, state.brush * (e.key === "]" ? 1.2 : 1 / 1.2)));
    if (state.tool === "brush" || state.tool === "eraser") setTool(state.tool);
    return draw();
  }
  if (e.target.matches("input[type=range]")) return;
  if (e.key === " " && canPlay()) {
    e.preventDefault();
    return state.playing ? stop() : play();
  }
  if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && canPlay()) {
    e.preventDefault();
    stop();
    return showFrame(state.frame + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1), { quiet: true });
  }
  if (e.key === "Alt" && state.pointer) {
    state.pointer.alt = true;
    draw();
  }
});

function canPlay() {
  return state.session?.kind === "video" && !state.busy;
}

document.addEventListener("keyup", (e) => {
  if (e.key === "Alt" && state.pointer) {
    state.pointer.alt = false;
    draw();
  }
});

const help = $("#help");

function openHelp(tab = "guide") {
  stop();
  help.hidden = false;
  $$("#helpTabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $$(".help-body").forEach((pane) => (pane.hidden = pane.dataset.pane !== tab));
  $("#helpClose").focus();
}

const closeHelp = () => (help.hidden = true);

$("#helpBtn").onclick = () => openHelp();
$("#helpClose").onclick = closeHelp;
help.addEventListener("click", (e) => e.target === help && closeHelp());
$$("#helpTabs button").forEach((b) => (b.onclick = () => openHelp(b.dataset.tab)));
$("#tourBtn").onclick = () => {
  closeHelp();
  startTour();
};

const TOUR = [
  { sel: "#drop", title: "Start here", text: "Drop a photo or video here, or click to choose one. It never leaves your computer." },
  { sel: "#stage", title: "Your picture", text: "<b>Click</b> anything you want hidden and the AI selects all of it. Click more spots to grow it. Pinch or scroll to zoom." },
  { sel: ".tools", title: "Selection tools", text: "<b>Select</b> uses AI, <b>Box</b> drags a rectangle, and <b>Brush</b> and <b>Erase</b> paint by hand. Undo and redo are underneath." },
  { sel: "#toolOpts", title: "Add or remove", text: "Switch between adding and removing, or hold <b>Alt</b> while clicking to remove a part." },
  { sel: "#objectsSection", title: "Objects", text: "Use one object per thing you hide, such as a face, a person, or a plate. <b>+ Add</b> starts the next one. Separate objects track more accurately." },
  { sel: "#effectSection", title: "Choose the effect", text: "Blur, Pixelate or Solid, with strength, edge padding and soft edge. <b>Secure mode</b> destroys the detail so it can't be recovered." },
  { sel: "#viewSeg", title: "Edit and Preview", text: "Edit shows coloured selections. <b>Preview</b> shows exactly what you'll export. <b>Tab</b> switches between them." },
  { sel: "#scrub", title: "Timeline", text: "Drag through the video. Green frames are covered, diamonds mark frames you selected yourself, and amber ticks are worth a quick check." },
  { sel: "#trackBtn", title: "Track", text: "One press follows every object through the whole video. After fixing a frame, press <b>Re-track</b>." },
  { sel: "#fileMeta .name-field", title: "Name your file", text: "Click the name to choose what the exported file is called." },
  { sel: "#exportBtn", title: "Export", text: "Saves a new file to Downloads with the effect burned into the pixels. Your original is never changed." },
  { sel: "#enginePill", title: "AI quality", text: "Fast, Balanced or Best. Choose Fast on older computers." },
  { sel: "#helpBtn", title: "Help any time", text: "The guide, the FAQ and this tour are all here. Press <b>?</b> to open it." },
];

const tour = { steps: [], index: 0 };

function visible(el) {
  return el && el.getClientRects().length > 0 && !el.closest("[hidden]");
}

function startTour() {
  stop();
  tour.steps = TOUR.filter((step) => visible($(step.sel)));
  tour.index = 0;
  $("#tour").hidden = false;
  showTourStep();
}

function endTour() {
  $("#tour").hidden = true;
  try {
    localStorage.setItem("blurlock.toured", "1");
  } catch {}
}

function showTourStep() {
  const step = tour.steps[tour.index];
  const r = $(step.sel).getBoundingClientRect();
  const pad = 6;
  Object.assign($("#tourSpot").style, {
    left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
  });
  $("#tourStep").textContent = `${tour.index + 1} of ${tour.steps.length}`;
  $("#tourTitle").textContent = step.title;
  $("#tourText").innerHTML = step.text;
  $("#tourBack").hidden = tour.index === 0;
  $("#tourNext").textContent = tour.index === tour.steps.length - 1 ? "Done" : "Next";

  const card = $("#tourCard");
  const cw = card.offsetWidth;
  const ch = card.offsetHeight;
  const gap = 16;
  const vw = innerWidth;
  const vh = innerHeight;
  const spots = [
    { left: r.right + gap, top: r.top },
    { left: r.left - cw - gap, top: r.top },
    { left: r.left, top: r.bottom + gap },
    { left: r.left, top: r.top - ch - gap },
  ];
  const fits = ({ left, top }) => left >= 12 && top >= 12 && left + cw <= vw - 12 && top + ch <= vh - 12;
  const clampSpot = ({ left, top }) => ({ left: Math.min(Math.max(12, left), vw - cw - 12), top: Math.min(Math.max(12, top), vh - ch - 12) });
  const big = r.width > vw * 0.5 && r.height > vh * 0.5;
  const pos = big ? { left: r.left + r.width / 2 - cw / 2, top: r.top + r.height / 2 - ch / 2 } : spots.find(fits) || clampSpot(spots[2]);
  card.style.left = `${pos.left}px`;
  card.style.top = `${pos.top}px`;
  $("#tourNext").focus();
}

function moveTour(delta) {
  const next = tour.index + delta;
  if (next >= tour.steps.length) return endTour();
  tour.index = Math.max(0, next);
  showTourStep();
}

$("#tourNext").onclick = () => moveTour(1);
$("#tourBack").onclick = () => moveTour(-1);
$("#tourSkip").onclick = endTour;
window.addEventListener("resize", () => !$("#tour").hidden && showTourStep());

document.addEventListener(
  "keydown",
  (e) => {
    if (!$("#tour").hidden) {
      if (e.key === "Escape") endTour();
      else if (e.key === "ArrowRight" || e.key === "Enter") moveTour(1);
      else if (e.key === "ArrowLeft") moveTour(-1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!help.hidden) {
      if (e.key === "Escape") closeHelp();
      e.stopImmediatePropagation();
      return;
    }
    if (e.key === "?" && !e.target.matches?.("input:not([type=range]), textarea")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openHelp();
    }
  },
  true
);

function maybeFirstTour() {
  let toured = false;
  try {
    toured = localStorage.getItem("blurlock.toured") === "1";
  } catch {}
  if (!toured) setTimeout(startTour, 400);
}

setTool("select");
renderEffect();
refreshEngine();

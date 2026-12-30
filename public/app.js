import { REOLINK_CATALOG, productUrl, findModel } from "./catalog.js";

// ---------- constants & helpers ----------
const MAX_FLOORS = 5;
const FILE_EXT = ".camdesign";
const AUTOSAVE_KEY = "camdesigner-autosave-v1";
// Camera color is derived from how the camera is powered/connected.
const POWER = {
  poe: { label: "PoE (wired)", color: "#3fb950" },
  wifi: { label: "WiFi – mains powered", color: "#2f81f7" },
  battery: { label: "WiFi – battery powered", color: "#e3b341" },
};
function setPower(cam, power) {
  cam.power = POWER[power] ? power : "poe";
  cam.color = POWER[cam.power].color;
}
const DORI = [
  { key: "I", name: "Identification", ppm: 250, cls: "dori-i", color: "#f85149" },
  { key: "R", name: "Recognition", ppm: 125, cls: "dori-r", color: "#e3b341" },
  { key: "O", name: "Observation", ppm: 62, cls: "dori-o", color: "#3fb950" },
  { key: "D", name: "Detection", ppm: 25, cls: "dori-d", color: "#58a6ff" },
];
const CAM_R = 10; // camera icon radius (screen px)

const $ = (id) => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const norm360 = (d) => ((d % 360) + 360) % 360;
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmtM = (m) => (m === Infinity ? "∞" : `${round(m, 1)} m`);

function toast(msg, isError = false) {
  const t = document.createElement("div");
  t.className = "toast" + (isError ? " error" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => (t.style.opacity = "0"), 2200);
  setTimeout(() => t.remove(), 2600);
}

// ---------- state ----------
let project;
const images = new Map(); // imageId -> { dataUrl, w, h, img }
const views = new Map(); // floorId -> { s, x, y }
let selectedId = null;
let selectedWallId = null;
let wallDraft = null; // { points:[], hover } while drawing a wall
let mode = "select"; // select | add | calibrate | wall | rect
let calib = null; // { p1, p2 }
let fileHandle = null;
let dirty = false;
const undoStack = [];
const redoStack = [];
let lastUndoKey = null;
let lastUndoTime = 0;
const opts = { dori: false, labels: true, grid: false };

function newFloor(name) {
  return { id: uid(), name, imageId: null, imageScale: 1, imageOpacity: 1, pxPerMeter: 50, cameras: [], walls: [] };
}
function newProject() {
  const f = newFloor("Ground floor");
  return { name: "New project", floors: [f], activeFloorId: f.id };
}
const activeFloor = () => project.floors.find((f) => f.id === project.activeFloorId) || project.floors[0];
const selectedCam = () => activeFloor().cameras.find((c) => c.id === selectedId) || null;
const selectedWall = () => (activeFloor().walls || []).find((w) => w.id === selectedWallId) || null;
const rectPoints = (a, b) => [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
function view() {
  const f = activeFloor();
  if (!views.has(f.id)) views.set(f.id, { s: 1, x: 40, y: 40 });
  return views.get(f.id);
}

// ---------- undo / redo ----------
function pushUndo(key = null) {
  const now = Date.now();
  if (key && key === lastUndoKey && now - lastUndoTime < 1500) {
    lastUndoTime = now;
    return markDirty();
  }
  lastUndoKey = key;
  lastUndoTime = now;
  undoStack.push(JSON.stringify(project));
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  markDirty();
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(project));
  project = JSON.parse(undoStack.pop());
  lastUndoKey = null;
  afterHistory();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(project));
  project = JSON.parse(redoStack.pop());
  lastUndoKey = null;
  afterHistory();
}
function afterHistory() {
  if (!selectedCam()) selectedId = null;
  if (!selectedWall()) selectedWallId = null;
  markDirty();
  refreshAll();
}
function markDirty() {
  dirty = true;
  updateHistoryButtons();
  scheduleAutosave();
}
function updateHistoryButtons() {
  $("btnUndo").disabled = !undoStack.length;
  $("btnRedo").disabled = !redoStack.length;
}

// ---------- camera model ----------
function cameraDefaults(x, y) {
  const n = project.floors.reduce((a, fl) => a + fl.cameras.length, 0) + 1;
  return {
    id: uid(), label: `Camera ${n}`, power: "poe", color: POWER.poe.color,
    source: "custom", model: null, variant: null,
    x, y, rotation: 0, hAngle: 90, vAngle: 50, range: 10, resolution: 2560,
    mountHeight: 2.5, tilt: 20, useVertical: false, notes: "",
  };
}
function applyVariant(cam) {
  const m = findModel(cam.model);
  if (!m) return;
  const v = m.variants.find((x) => x.id === cam.variant) || m.variants[0];
  cam.variant = v.id;
  cam.hAngle = v.h;
  cam.vAngle = v.v;
  cam.resolution = m.res;
  setPower(cam, m.power);
}
// Ground footprint derived from mounting height, tilt and vertical FOV.
function camGeometry(cam) {
  let near = 0, far = Infinity;
  if (cam.useVertical) {
    const h = Math.max(0.01, cam.mountHeight);
    const lower = cam.tilt + cam.vAngle / 2;
    const upper = cam.tilt - cam.vAngle / 2;
    near = lower >= 90 ? 0 : h / Math.tan(rad(lower));
    far = upper <= 0 ? Infinity : h / Math.tan(rad(upper));
  }
  const effFar = Math.min(far, cam.range);
  const dori = DORI.map((d) => ({ ...d, dist: cam.resolution / (d.ppm * rad(Math.min(cam.hAngle, 360))) }));
  return { near: Math.min(near, effFar), far, effFar, dori };
}
function sectorArea(cam) {
  const g = camGeometry(cam);
  return (rad(Math.min(cam.hAngle, 360)) / 2) * (g.effFar ** 2 - g.near ** 2);
}

// ---------- obstacles (walls) & line of sight ----------
const WALL_COLOR = "#c0692b";
function wallSegments(f, onlyBlocking = true) {
  const segs = [];
  for (const w of f.walls || []) {
    if (onlyBlocking && w.blocks === false) continue;
    const p = w.points;
    for (let i = 0; i < p.length - 1; i++) segs.push([p[i].x, p[i].y, p[i + 1].x, p[i + 1].y]);
    if (w.closed && p.length > 2) segs.push([p[p.length - 1].x, p[p.length - 1].y, p[0].x, p[0].y]);
  }
  return segs;
}
function distToSeg(px, py, s) {
  const ex = s[2] - s[0], ey = s[3] - s[1];
  const l2 = ex * ex + ey * ey;
  const t = l2 ? clamp(((px - s[0]) * ex + (py - s[1]) * ey) / l2, 0, 1) : 0;
  return Math.hypot(px - (s[0] + t * ex), py - (s[1] + t * ey));
}
// Distance along the ray (o + t·d) to the nearest segment, or Infinity.
function rayHit(ox, oy, dx, dy, segs) {
  let best = Infinity;
  for (const s of segs) {
    const ex = s[2] - s[0], ey = s[3] - s[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const px = s[0] - ox, py = s[1] - oy;
    const t = (px * ey - py * ex) / den;
    const u = (px * dy - py * dx) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best) best = t;
  }
  return best;
}
// Rays across the camera's horizontal FOV (1° steps plus both sides of every wall corner),
// each with the distance to the first blocking wall.
function camRays(cam, f, segs) {
  const ppm = f.pxPerMeter;
  const geo = camGeometry(cam);
  const h = rad(Math.min(cam.hAngle, 360));
  const a0 = rad(cam.rotation) - h / 2;
  const R = cam.range * ppm;
  const near = segs.filter((s) => distToSeg(cam.x, cam.y, s) < R);
  const ts = [];
  const n = Math.max(2, Math.ceil(deg(h)));
  for (let i = 0; i <= n; i++) ts.push((h * i) / n);
  const EPS = 1e-4, TWO_PI = Math.PI * 2;
  for (const s of near) {
    for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
      const t = (((Math.atan2(y - cam.y, x - cam.x) - a0) % TWO_PI) + TWO_PI) % TWO_PI;
      if (t - EPS > 0 && t - EPS < h) ts.push(t - EPS);
      if (t + EPS > 0 && t + EPS < h) ts.push(t + EPS);
    }
  }
  ts.sort((a, b) => a - b);
  const rays = ts.map((t) => {
    const a = a0 + t, dx = Math.cos(a), dy = Math.sin(a);
    return { a, dx, dy, hit: near.length ? rayHit(cam.x, cam.y, dx, dy, near) : Infinity };
  });
  return { rays, R, near: geo.near * ppm, eff: geo.effFar * ppm, geo };
}
// Polygon of the visible ring between rIn and rOut, cut by walls.
function ringPath(g, cam, rays, rIn, rOut) {
  g.beginPath();
  rays.forEach((r, i) => {
    const d = Math.min(r.hit, rOut);
    if (i) g.lineTo(cam.x + r.dx * d, cam.y + r.dy * d);
    else g.moveTo(cam.x + r.dx * d, cam.y + r.dy * d);
  });
  for (let i = rays.length - 1; i >= 0; i--) {
    const d = Math.min(rays[i].hit, rIn);
    g.lineTo(cam.x + rays[i].dx * d, cam.y + rays[i].dy * d);
  }
  g.closePath();
}
function ringArea(rays, rIn, rOut) {
  let a = 0;
  for (let i = 0; i < rays.length - 1; i++) {
    const p = rays[i], q = rays[i + 1];
    const o1 = Math.min(p.hit, rOut), o2 = Math.min(q.hit, rOut);
    const i1 = Math.min(p.hit, rIn), i2 = Math.min(q.hit, rIn);
    a += 0.5 * (o1 * o2 - i1 * i2) * Math.sin(q.a - p.a);
  }
  return a;
}
// Visible ground area in m² after walls.
function visibleArea(cam, f, segs = wallSegments(f)) {
  const r = camRays(cam, f, segs);
  return ringArea(r.rays, r.near, r.eff) / f.pxPerMeter ** 2;
}

// ---------- canvas & rendering ----------
const canvas = $("canvas");
const ctx = canvas.getContext("2d");
let W = 0, H = 0, DPR = 1;
let renderQueued = false;
const hatch = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const g = c.getContext("2d");
  g.strokeStyle = "rgba(120,120,120,.7)";
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, 8); g.lineTo(8, 0); g.stroke();
  return ctx.createPattern(c, "repeat");
})();

function resize() {
  const r = canvas.getBoundingClientRect();
  DPR = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  render();
}
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
const w2s = (p, v = view()) => ({ x: p.x * v.s + v.x, y: p.y * v.s + v.y });
const s2w = (p, v = view()) => ({ x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s });

function drawCoverage(g, cam, f, scale, highlight, segs) {
  const { rays, R, near, eff, geo } = camRays(cam, f, segs);
  // effective (visible) area
  ringPath(g, cam, rays, near, eff);
  g.globalAlpha = highlight ? 0.32 : 0.22;
  g.fillStyle = cam.color;
  g.fill();
  g.globalAlpha = 0.95;
  g.strokeStyle = cam.color;
  g.lineWidth = (highlight ? 2.5 : 1.5) / scale;
  g.lineJoin = "round";
  g.stroke();
  // blind zone below the camera
  if (near > 0) {
    ringPath(g, cam, rays, 0, near);
    g.globalAlpha = 0.8;
    g.fillStyle = hatch;
    g.fill();
  }
  // configured range beyond what the tilted lens actually sees
  if (eff < R) {
    ringPath(g, cam, rays, eff, R);
    g.globalAlpha = 0.6;
    g.setLineDash([6 / scale, 5 / scale]);
    g.lineWidth = 1 / scale;
    g.stroke();
    g.setLineDash([]);
  }
  if (opts.dori) {
    g.lineWidth = 1.5 / scale;
    g.setLineDash([4 / scale, 4 / scale]);
    for (const d of geo.dori) {
      const r = d.dist * f.pxPerMeter;
      if (r <= near || r >= eff) continue;
      g.beginPath();
      let pen = false;
      for (const ray of rays) {
        if (ray.hit < r) { pen = false; continue; }
        const x = cam.x + ray.dx * r, y = cam.y + ray.dy * r;
        if (pen) g.lineTo(x, y); else g.moveTo(x, y);
        pen = true;
      }
      g.globalAlpha = 0.9;
      g.strokeStyle = d.color;
      g.stroke();
    }
    g.setLineDash([]);
  }
  g.globalAlpha = 1;
}

function drawWalls(f, v) {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const all = [...(f.walls || [])];
  if (drag?.type === "rect") all.push({ id: "_draft", points: rectPoints(drag.p1, drag.p2), closed: true, thickness: 0.15 });
  for (const w of all) {
    if (w.points.length < 2) continue;
    ctx.beginPath();
    w.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (w.closed) {
      ctx.closePath();
      ctx.fillStyle = w.blocks === false ? "rgba(120,120,120,.18)" : "rgba(192,105,43,.35)";
      ctx.fill();
    }
    ctx.lineWidth = Math.max((w.thickness || 0.2) * f.pxPerMeter, 3 / v.s);
    ctx.strokeStyle = w.blocks === false ? "rgba(140,140,140,.75)" : WALL_COLOR;
    if (w.blocks === false) ctx.setLineDash([8 / v.s, 6 / v.s]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (w.id === selectedWallId) {
      ctx.lineWidth = 2 / v.s;
      ctx.strokeStyle = "#58a6ff";
      ctx.stroke();
    }
  }
  ctx.lineCap = "butt";
}
function drawWallHandles(w, v) {
  for (const p of w.points) {
    const s = w2s(p, v);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#58a6ff";
    ctx.lineWidth = 2;
    ctx.fillRect(s.x - 5, s.y - 5, 10, 10);
    ctx.strokeRect(s.x - 5, s.y - 5, 10, 10);
  }
}
function drawWallDraft(f, v) {
  const pts = [...wallDraft.points];
  if (wallDraft.hover) pts.push(wallDraft.hover);
  if (!pts.length) return;
  const sp = pts.map((p) => w2s(p, v));
  ctx.strokeStyle = WALL_COLOR;
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  sp.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
  ctx.setLineDash([]);
  for (const p of sp) { ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fillStyle = WALL_COLOR; ctx.fill(); }
  if (pts.length >= 2) {
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    const s = sp[sp.length - 1];
    const txt = `${round(Math.hypot(b.x - a.x, b.y - a.y) / f.pxPerMeter, 2)} m`;
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(0,0,0,.75)";
    ctx.strokeText(txt, s.x + 10, s.y - 6);
    ctx.fillStyle = "#fff";
    ctx.fillText(txt, s.x + 10, s.y - 6);
  }
}

function handlePositions(cam, v = view()) {
  const f = activeFloor();
  const c = w2s(cam, v);
  const Rs = Math.max(cam.range * f.pxPerMeter * v.s, 50);
  const a = rad(cam.rotation);
  const half = rad(Math.min(cam.hAngle, 359.9) / 2);
  const re = Rs * 0.75;
  return {
    center: c,
    rot: { x: c.x + Math.cos(a) * Rs, y: c.y + Math.sin(a) * Rs },
    edgeA: { x: c.x + Math.cos(a - half) * re, y: c.y + Math.sin(a - half) * re },
    edgeB: { x: c.x + Math.cos(a + half) * re, y: c.y + Math.sin(a + half) * re },
  };
}

function render() {
  const f = activeFloor();
  if (!f) return;
  const v = view();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = "#0b0f13";
  ctx.fillRect(0, 0, W, H);

  ctx.setTransform(DPR * v.s, 0, 0, DPR * v.s, DPR * v.x, DPR * v.y);
  const im = f.imageId && images.get(f.imageId);
  if (im) {
    const iw = im.w * f.imageScale, ih = im.h * f.imageScale;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, iw, ih);
    ctx.globalAlpha = f.imageOpacity;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im.img, 0, 0, iw, ih);
    ctx.globalAlpha = 1;
  }
  if (opts.grid || !im) drawGrid(f, v, !!im);

  const cams = f.cameras;
  const segs = wallSegments(f);
  for (const c of cams) if (c.id !== selectedId) drawCoverage(ctx, c, f, v.s, false, segs);
  const sel = selectedCam();
  if (sel) drawCoverage(ctx, sel, f, v.s, true, segs);
  drawWalls(f, v);

  // screen-space overlays
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const selW = selectedWall();
  if (selW && mode === "select") drawWallHandles(selW, v);
  for (const c of cams) drawCameraIcon(c, v, c.id === selectedId);
  if (sel) drawHandles(sel, v);
  if (opts.dori) drawDoriLabels(cams, f, v, segs);
  if (mode === "calibrate" && calib) drawCalibration(v);
  if (mode === "wall" && wallDraft) drawWallDraft(f, v);
  drawScaleBar(f, v);
}

function drawGrid(f, v, onImage) {
  const step = f.pxPerMeter;
  if (step * v.s < 6) return;
  const tl = s2w({ x: 0, y: 0 }, v), br = s2w({ x: W, y: H }, v);
  ctx.lineWidth = 1 / v.s;
  ctx.strokeStyle = onImage ? "rgba(0,0,0,.12)" : "rgba(255,255,255,.06)";
  ctx.beginPath();
  for (let x = Math.floor(tl.x / step) * step; x < br.x; x += step) { ctx.moveTo(x, tl.y); ctx.lineTo(x, br.y); }
  for (let y = Math.floor(tl.y / step) * step; y < br.y; y += step) { ctx.moveTo(tl.x, y); ctx.lineTo(br.x, y); }
  ctx.stroke();
}

function drawCameraIcon(c, v, selected) {
  const p = w2s(c, v);
  const a = rad(c.rotation);
  if (selected) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, CAM_R + 5, 0, Math.PI * 2);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.beginPath();
  ctx.arc(p.x, p.y, CAM_R, 0, Math.PI * 2);
  ctx.fillStyle = c.color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fff";
  ctx.stroke();
  // lens direction marker
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(a);
  ctx.beginPath();
  ctx.moveTo(CAM_R - 1, -5); ctx.lineTo(CAM_R + 7, 0); ctx.lineTo(CAM_R - 1, 5); ctx.closePath();
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.restore();
  if (opts.labels) {
    ctx.font = "600 12px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(0,0,0,.75)";
    ctx.strokeText(c.label, p.x, p.y + CAM_R + 5);
    ctx.fillStyle = "#fff";
    ctx.fillText(c.label, p.x, p.y + CAM_R + 5);
  }
}

function drawHandles(c, v) {
  const h = handlePositions(c, v);
  ctx.strokeStyle = "rgba(255,255,255,.7)";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(h.center.x, h.center.y); ctx.lineTo(h.rot.x, h.rot.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(h.rot.x, h.rot.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#fff"; ctx.fill();
  ctx.strokeStyle = c.color; ctx.lineWidth = 3; ctx.stroke();
  if (c.hAngle < 360) {
    for (const e of [h.edgeA, h.edgeB]) {
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.fillRect(e.x - 5, e.y - 5, 10, 10);
      ctx.strokeRect(e.x - 5, e.y - 5, 10, 10);
    }
  }
}

function drawDoriLabels(cams, f, v, segs) {
  ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const c of cams) {
    const g = camGeometry(c);
    const p = w2s(c, v);
    const a = rad(c.rotation);
    const block = rayHit(c.x, c.y, Math.cos(a), Math.sin(a), segs) / f.pxPerMeter;
    for (const d of g.dori) {
      if (d.dist <= g.near || d.dist >= g.effFar || d.dist >= block) continue;
      const r = d.dist * f.pxPerMeter * v.s;
      if (r < 14) continue;
      const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
      ctx.fillStyle = "rgba(0,0,0,.65)";
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = d.color;
      ctx.fillText(d.key, x, y + 0.5);
    }
  }
}

function drawCalibration(v) {
  const a = w2s(calib.p1, v);
  const b = calib.p2 ? w2s(calib.p2, v) : lastMouse;
  if (!b) return;
  ctx.strokeStyle = "#ff3b8d";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  for (const p of [a, b]) { ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fillStyle = "#ff3b8d"; ctx.fill(); }
}

function drawScaleBar(f, v) {
  const pxPerM = f.pxPerMeter * v.s;
  const target = 120 / pxPerM;
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
  const m = steps.find((s) => s >= target) || 500;
  const len = m * pxPerM;
  const x = 16, y = H - 22;
  ctx.fillStyle = "rgba(0,0,0,.6)";
  ctx.fillRect(x - 6, y - 18, len + 12, 28);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.moveTo(x + len, y - 4); ctx.lineTo(x + len, y + 4); ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "11px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(`${m} m`, x + len / 2, y - 3);
}

// ---------- view helpers ----------
function zoomAt(factor, sx = W / 2, sy = H / 2) {
  const v = view();
  const ns = clamp(v.s * factor, 0.02, 40);
  const k = ns / v.s;
  v.x = sx - (sx - v.x) * k;
  v.y = sy - (sy - v.y) * k;
  v.s = ns;
  updateZoomLabel();
  requestRender();
}
function contentBounds(f) {
  const im = f.imageId && images.get(f.imageId);
  let b = im ? { x0: 0, y0: 0, x1: im.w * f.imageScale, y1: im.h * f.imageScale } : null;
  for (const c of f.cameras) {
    const r = Math.max(c.range * f.pxPerMeter, 20);
    const cb = { x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r };
    b = b ? { x0: Math.min(b.x0, cb.x0), y0: Math.min(b.y0, cb.y0), x1: Math.max(b.x1, cb.x1), y1: Math.max(b.y1, cb.y1) } : cb;
  }
  for (const w of f.walls || []) for (const p of w.points) {
    b = b ? { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) } : { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  }
  return b;
}
function fitView() {
  const f = activeFloor();
  const v = view();
  const b = contentBounds(f);
  if (!b || W === 0) {
    Object.assign(v, { s: 1, x: W / 2, y: H / 2 });
  } else {
    const bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(b.y1 - b.y0, 1);
    v.s = clamp(Math.min((W - 60) / bw, (H - 60) / bh), 0.02, 40);
    v.x = (W - bw * v.s) / 2 - b.x0 * v.s;
    v.y = (H - bh * v.s) / 2 - b.y0 * v.s;
  }
  updateZoomLabel();
  requestRender();
}
function updateZoomLabel() {
  $("zoomLabel").textContent = Math.round(view().s * 100) + "%";
}

// ---------- pointer interaction ----------
let drag = null; // { type, ... }
let lastMouse = null;
let spaceDown = false;

function hitTest(sp) {
  const f = activeFloor();
  const v = view();
  const sel = selectedCam();
  if (sel && mode === "select") {
    const h = handlePositions(sel, v);
    if (Math.hypot(sp.x - h.rot.x, sp.y - h.rot.y) <= 10) return { type: "rotate", cam: sel };
    if (sel.hAngle < 360) {
      if (Math.abs(sp.x - h.edgeA.x) <= 8 && Math.abs(sp.y - h.edgeA.y) <= 8) return { type: "angle", cam: sel };
      if (Math.abs(sp.x - h.edgeB.x) <= 8 && Math.abs(sp.y - h.edgeB.y) <= 8) return { type: "angle", cam: sel };
    }
  }
  for (let i = f.cameras.length - 1; i >= 0; i--) {
    const c = f.cameras[i];
    const p = w2s(c, v);
    if (Math.hypot(sp.x - p.x, sp.y - p.y) <= CAM_R + 4) return { type: "camera", cam: c };
  }
  if (mode !== "select") return null;
  const selW = selectedWall();
  if (selW) {
    for (let i = 0; i < selW.points.length; i++) {
      const p = w2s(selW.points[i], v);
      if (Math.abs(sp.x - p.x) <= 7 && Math.abs(sp.y - p.y) <= 7) return { type: "vertex", wall: selW, idx: i };
    }
  }
  const wp = s2w(sp, v);
  const walls = f.walls || [];
  for (let i = walls.length - 1; i >= 0; i--) {
    const w = walls[i];
    const tol = Math.max(6, ((w.thickness || 0.2) * f.pxPerMeter * v.s) / 2 + 3) / v.s;
    if (wallSegments({ walls: [w] }, false).some((s) => distToSeg(wp.x, wp.y, s) <= tol)) return { type: "wall", wall: w };
  }
  return null;
}
// Snap a drawing point to existing wall corners (10 px) or, with Shift, to 15° steps from the previous point.
function snapWallPoint(wp, sp, prev, shift, exclude = null) {
  const f = activeFloor();
  const v = view();
  const cands = [...(f.walls || []).flatMap((w) => w.points), ...(wallDraft?.points || [])];
  let best = null, bd = 10;
  for (const p of cands) {
    if (p === exclude) continue;
    const s = w2s(p, v);
    const d = Math.hypot(s.x - sp.x, s.y - sp.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (best) return { x: best.x, y: best.y, snapped: true };
  if (shift && prev) {
    const len = Math.hypot(wp.x - prev.x, wp.y - prev.y);
    const a = rad(Math.round(deg(Math.atan2(wp.y - prev.y, wp.x - prev.x)) / 15) * 15);
    return { x: prev.x + Math.cos(a) * len, y: prev.y + Math.sin(a) * len };
  }
  return { x: wp.x, y: wp.y };
}
function wallClick(wp, sp, e) {
  if (!wallDraft) wallDraft = { points: [] };
  const pts = wallDraft.points;
  const p = snapWallPoint(wp, sp, pts[pts.length - 1], e.shiftKey);
  const first = pts[0];
  if (first && pts.length >= 3 && p.x === first.x && p.y === first.y) return finishWall(true);
  const last = pts[pts.length - 1];
  if (last && Math.hypot(last.x - p.x, last.y - p.y) * view().s < 3) return; // double-click / duplicate point
  pts.push({ x: p.x, y: p.y });
  requestRender();
}
function finishWall(closed = false) {
  const pts = wallDraft?.points || [];
  wallDraft = null;
  if (pts.length >= 2) {
    pushUndo();
    const f = activeFloor();
    f.walls = f.walls || [];
    f.walls.push({ id: uid(), label: `Wall ${f.walls.length + 1}`, points: pts, closed: closed && pts.length >= 3, thickness: 0.2, blocks: true });
    updateCoverageStats();
    renderFloors();
    renderFloorSettings();
  }
  requestRender();
}
const evPos = (e) => {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
};

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  const sp = evPos(e);
  const wp = s2w(sp);
  const v = view();
  if (e.button === 2 && mode === "wall" && wallDraft) { finishWall(); return; }
  if (e.button === 1 || e.button === 2 || spaceDown) {
    drag = { type: "pan", sx: sp.x, sy: sp.y, vx: v.x, vy: v.y };
    canvas.style.cursor = "grabbing";
    return;
  }
  if (e.button !== 0) return;
  if (mode === "wall") { wallClick(wp, sp, e); return; }
  if (mode === "rect") {
    const p = snapWallPoint(wp, sp, null, false);
    drag = { type: "rect", p1: p, p2: p };
    return;
  }
  if (mode === "add") {
    addCamera(wp);
    if (!e.shiftKey) setMode("select");
    return;
  }
  if (mode === "calibrate") {
    if (!calib || calib.p2) calib = { p1: wp, p2: null };
    else { calib.p2 = wp; finishCalibration(); }
    requestRender();
    return;
  }
  const hit = hitTest(sp);
  if (hit?.cam) {
    if (selectedId !== hit.cam.id) select(hit.cam.id);
    pushUndo();
    if (hit.type === "camera") drag = { type: "move", cam: hit.cam, dx: wp.x - hit.cam.x, dy: wp.y - hit.cam.y };
    else drag = { type: hit.type, cam: hit.cam };
  } else if (hit?.wall) {
    if (selectedWallId !== hit.wall.id) selectWall(hit.wall.id);
    pushUndo();
    drag = hit.type === "vertex" ? { type: "vertex", wall: hit.wall, idx: hit.idx } : { type: "wallmove", wall: hit.wall, last: wp };
  } else {
    if (selectedId || selectedWallId) select(null);
    drag = { type: "pan", sx: sp.x, sy: sp.y, vx: v.x, vy: v.y, click: true };
    canvas.style.cursor = "grabbing";
  }
});

canvas.addEventListener("pointermove", (e) => {
  const sp = evPos(e);
  lastMouse = sp;
  const wp = s2w(sp);
  const f = activeFloor();
  $("statusPos").textContent = `x ${round(wp.x / f.pxPerMeter, 2)} m · y ${round(wp.y / f.pxPerMeter, 2)} m`;
  if (!drag) {
    if (mode === "select") {
      const hit = hitTest(sp);
      canvas.style.cursor = spaceDown ? "grab" : hit ? (hit.type === "camera" || hit.type === "wall" ? "move" : "crosshair") : "default";
    }
    if (mode === "calibrate" && calib && !calib.p2) requestRender();
    if (mode === "wall" && wallDraft) {
      wallDraft.hover = snapWallPoint(wp, sp, wallDraft.points[wallDraft.points.length - 1], e.shiftKey);
      requestRender();
    }
    return;
  }
  const v = view();
  if (drag.type === "pan") {
    v.x = drag.vx + (sp.x - drag.sx);
    v.y = drag.vy + (sp.y - drag.sy);
  } else if (drag.type === "rect") {
    drag.p2 = e.shiftKey
      ? (() => { const d = Math.max(Math.abs(wp.x - drag.p1.x), Math.abs(wp.y - drag.p1.y)); return { x: drag.p1.x + Math.sign(wp.x - drag.p1.x) * d, y: drag.p1.y + Math.sign(wp.y - drag.p1.y) * d }; })()
      : snapWallPoint(wp, sp, null, false);
  } else if (drag.type === "wallmove") {
    const dx = wp.x - drag.last.x, dy = wp.y - drag.last.y;
    for (const p of drag.wall.points) { p.x += dx; p.y += dy; }
    drag.last = wp;
    drag.moved = true;
  } else if (drag.type === "vertex") {
    const pts = drag.wall.points;
    const prev = pts[drag.idx - 1] || (drag.wall.closed ? pts[pts.length - 1] : pts[drag.idx + 1]);
    const p = snapWallPoint(wp, sp, prev, e.shiftKey, pts[drag.idx]);
    pts[drag.idx].x = p.x;
    pts[drag.idx].y = p.y;
    drag.moved = true;
  } else if (drag.type === "move") {
    drag.cam.x = wp.x - drag.dx;
    drag.cam.y = wp.y - drag.dy;
    drag.moved = true;
  } else if (drag.type === "rotate") {
    const c = drag.cam;
    let r = deg(Math.atan2(wp.y - c.y, wp.x - c.x));
    if (e.shiftKey) r = Math.round(r / 15) * 15;
    c.rotation = round(norm360(r), 0);
    if (!e.altKey) {
      const d = Math.hypot(wp.x - c.x, wp.y - c.y) / f.pxPerMeter;
      if (d * f.pxPerMeter * v.s > 50) c.range = clamp(round(d, 1), 0.5, 500);
    }
    drag.moved = true;
  } else if (drag.type === "angle") {
    const c = drag.cam;
    const a = deg(Math.atan2(wp.y - c.y, wp.x - c.x));
    let diff = Math.abs(((a - c.rotation + 540) % 360) - 180);
    let h = clamp(Math.round(diff * 2), 1, 359);
    if (e.shiftKey) h = Math.round(h / 5) * 5;
    c.hAngle = h;
    drag.moved = true;
  }
  requestRender();
  if (drag.moved) syncPropsLive();
});

function endDrag() {
  if (drag?.type === "rect") {
    const { p1, p2 } = drag;
    drag = null;
    if (Math.abs(p2.x - p1.x) * view().s > 4 && Math.abs(p2.y - p1.y) * view().s > 4) {
      pushUndo();
      const f = activeFloor();
      f.walls = f.walls || [];
      f.walls.push({ id: uid(), label: `Obstacle ${f.walls.length + 1}`, points: rectPoints(p1, p2), closed: true, thickness: 0.1, blocks: true });
      updateCoverageStats();
      renderFloors();
      renderFloorSettings();
    }
    requestRender();
    return;
  }
  if (drag && drag.type !== "pan" && !drag.moved) {
    // nothing actually changed: drop the speculative undo snapshot
    undoStack.pop();
    updateHistoryButtons();
  }
  if (drag && drag.moved) {
    renderCamList();
    updateCoverageStats();
    if (drag.wall) renderProps();
  }
  drag = null;
  canvas.style.cursor = mode === "select" ? "default" : "crosshair";
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const sp = evPos(e);
  zoomAt(Math.exp(-e.deltaY * 0.0015), sp.x, sp.y);
}, { passive: false });
canvas.addEventListener("dblclick", (e) => {
  if (mode === "wall") { finishWall(); return; }
  const hit = hitTest(evPos(e));
  if (hit && hit.type === "camera") {
    const el = document.querySelector("#props [data-k=label]");
    if (el) { el.focus(); el.select(); }
  } else if (hit && hit.type === "vertex" && hit.wall.points.length > 2) {
    pushUndo();
    hit.wall.points.splice(hit.idx, 1);
    if (hit.wall.points.length < 3) hit.wall.closed = false;
    renderProps(); updateCoverageStats(); requestRender();
  }
});

function setMode(m) {
  if (mode === "wall" && m !== "wall" && wallDraft) finishWall();
  mode = m;
  if (m !== "calibrate") calib = null;
  if (m !== "select" && selectedWallId) { selectedWallId = null; renderProps(); }
  $("btnAddCam").classList.toggle("active", m === "add");
  $("btnCalibrate").classList.toggle("active", m === "calibrate");
  $("btnWall").classList.toggle("active", m === "wall");
  $("btnRect").classList.toggle("active", m === "rect");
  canvas.style.cursor = m === "select" ? "default" : "crosshair";
  const msg = {
    select: "Drag cameras to move · drag the round handle to rotate / set range · square handles change the angle · click a wall to edit it · wheel to zoom · drag empty area to pan",
    add: "Click on the map to place a camera (hold Shift to place several) · Esc to cancel",
    calibrate: "Click two points of a known distance (e.g. a wall) · Esc to cancel",
    wall: "Click to add wall corners (Shift snaps 15°, corners snap to existing walls) · double-click / right-click / Enter ends the wall · click the first corner to close it · Esc to exit",
    rect: "Drag to draw a rectangular obstacle (pillar, furniture, room…) · Shift for a square · Esc to exit",
  }[m];
  $("statusMode").textContent = msg;
  requestRender();
}

function finishCalibration() {
  const f = activeFloor();
  const d = Math.hypot(calib.p2.x - calib.p1.x, calib.p2.y - calib.p1.y);
  if (d < 2) { toast("Points are too close", true); calib = null; return; }
  const current = round(d / f.pxPerMeter, 2);
  const ans = prompt(`Real distance between the two points in meters:`, current);
  const m = parseFloat(String(ans).replace(",", "."));
  if (ans !== null && m > 0) {
    pushUndo();
    f.pxPerMeter = round(d / m, 3);
    toast(`Scale set: ${round(f.pxPerMeter, 2)} px per meter`);
    renderFloorSettings();
    renderProps();
    updateCoverageStats();
  }
  setMode("select");
}

// ---------- keyboard ----------
window.addEventListener("keydown", (e) => {
  const inField = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); saveProject(e.shiftKey); return; }
  if ((e.ctrlKey || e.metaKey) && k === "o") { e.preventDefault(); openProject(); return; }
  if (inField) return;
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "d") { e.preventDefault(); duplicateSelected(); return; }
  if (e.key === " ") { spaceDown = true; canvas.style.cursor = "grab"; e.preventDefault(); return; }
  if (e.key === "Escape") { if (mode === "wall" && wallDraft) finishWall(); else setMode("select"); return; }
  if (e.key === "Enter" && mode === "wall") { finishWall(); return; }
  if (e.key === "Delete" || e.key === "Backspace") { deleteSelected(); return; }
  if (k === "a") setMode(mode === "add" ? "select" : "add");
  if (k === "w") setMode(mode === "wall" ? "select" : "wall");
  if (k === "o") setMode(mode === "rect" ? "select" : "rect");
  if (k === "f") fitView();
  if (k === "+" || k === "=") zoomAt(1.2);
  if (k === "-") zoomAt(1 / 1.2);
  const cam = selectedCam();
  if (cam && (k === "r" || k === "q" || k === "e")) {
    pushUndo("kbd-rot-" + cam.id);
    cam.rotation = norm360(cam.rotation + (k === "q" || e.shiftKey ? -5 : 5));
    syncPropsLive(); requestRender();
  }
  if (cam && e.key.startsWith("Arrow")) {
    e.preventDefault();
    pushUndo("kbd-move-" + cam.id);
    const step = (e.shiftKey ? 10 : 1) / view().s;
    if (e.key === "ArrowLeft") cam.x -= step;
    if (e.key === "ArrowRight") cam.x += step;
    if (e.key === "ArrowUp") cam.y -= step;
    if (e.key === "ArrowDown") cam.y += step;
    syncPropsLive(); requestRender();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.key === " ") { spaceDown = false; canvas.style.cursor = "default"; }
});

// ---------- camera operations ----------
function addCamera(wp) {
  pushUndo();
  const c = cameraDefaults(wp.x, wp.y);
  activeFloor().cameras.push(c);
  select(c.id);
  renderCamList();
  updateCoverageStats();
}
function deleteSelected() {
  const f = activeFloor();
  const wall = selectedWall();
  if (wall) {
    pushUndo();
    f.walls = f.walls.filter((w) => w.id !== wall.id);
    select(null);
    renderFloors();
    updateCoverageStats();
    return;
  }
  const cam = selectedCam();
  if (!cam) return;
  pushUndo();
  f.cameras = f.cameras.filter((c) => c.id !== cam.id);
  select(null);
  renderCamList();
  updateCoverageStats();
}
function duplicateSelected() {
  const cam = selectedCam();
  if (!cam) return;
  pushUndo();
  const off = 20 / view().s;
  const c = { ...cam, id: uid(), label: cam.label + " copy", x: cam.x + off, y: cam.y + off };
  activeFloor().cameras.push(c);
  select(c.id);
  renderCamList();
  updateCoverageStats();
}
function select(id) {
  selectedId = id;
  selectedWallId = null;
  renderProps();
  renderCamList();
  requestRender();
}
function selectWall(id) {
  selectedWallId = id;
  selectedId = null;
  renderProps();
  renderCamList();
  requestRender();
}

// ---------- floors panel ----------
function renderFloors() {
  const ul = $("floorList");
  ul.innerHTML = "";
  project.floors.forEach((f, i) => {
    const li = document.createElement("li");
    li.className = f.id === project.activeFloorId ? "active" : "";
    li.innerHTML = `<span class="fname" title="Double-click to rename">${i + 1}. ${esc(f.name)}</span>
      <span class="muted">${f.cameras.length}📷${f.walls?.length ? ` ${f.walls.length}🧱` : ""}</span>
      <button class="icon-btn" data-a="up" title="Move up" ${i === 0 ? "disabled" : ""}>▲</button>
      <button class="icon-btn" data-a="down" title="Move down" ${i === project.floors.length - 1 ? "disabled" : ""}>▼</button>
      <button class="icon-btn" data-a="del" title="Delete floor">✕</button>`;
    li.addEventListener("click", (e) => {
      const a = e.target.dataset?.a;
      if (a === "up" || a === "down") {
        pushUndo();
        const j = a === "up" ? i - 1 : i + 1;
        [project.floors[i], project.floors[j]] = [project.floors[j], project.floors[i]];
        renderFloors();
      } else if (a === "del") {
        deleteFloor(f);
      } else if (f.id !== project.activeFloorId) {
        switchFloor(f.id);
      }
    });
    li.querySelector(".fname").addEventListener("dblclick", () => { $("floorName").focus(); $("floorName").select(); });
    ul.appendChild(li);
  });
  $("floorCount").textContent = `(${project.floors.length}/${MAX_FLOORS})`;
  $("btnAddFloor").disabled = project.floors.length >= MAX_FLOORS;
}
function switchFloor(id) {
  if (wallDraft) finishWall();
  project.activeFloorId = id;
  selectedId = null;
  selectedWallId = null;
  const first = !views.has(id);
  refreshAll();
  if (first) fitView();
}
function addFloor() {
  if (project.floors.length >= MAX_FLOORS) return toast(`A project can contain up to ${MAX_FLOORS} floors`, true);
  pushUndo();
  const names = ["Ground floor", "First floor", "Second floor", "Third floor", "Fourth floor", "Basement"];
  const name = names.find((n) => !project.floors.some((f) => f.name === n)) || `Floor ${project.floors.length + 1}`;
  const f = newFloor(name);
  f.pxPerMeter = activeFloor().pxPerMeter;
  project.floors.push(f);
  switchFloor(f.id);
}
function deleteFloor(f) {
  if (project.floors.length <= 1) return toast("A project needs at least one floor", true);
  if (!confirm(`Delete floor "${f.name}" with ${f.cameras.length} camera(s)?`)) return;
  pushUndo();
  const idx = project.floors.indexOf(f);
  project.floors.splice(idx, 1);
  if (project.activeFloorId === f.id) project.activeFloorId = project.floors[Math.max(0, idx - 1)].id;
  selectedId = null;
  selectedWallId = null;
  refreshAll();
}

function renderFloorSettings() {
  const f = activeFloor();
  const im = f.imageId && images.get(f.imageId);
  $("floorName").value = f.name;
  const pct = Math.round(f.imageScale * 100);
  $("imgScale").value = clamp(pct, 5, 500);
  $("imgScaleNum").value = pct;
  $("imgScaleVal").textContent = im ? `(${round((im.w * f.imageScale) / f.pxPerMeter, 1)} × ${round((im.h * f.imageScale) / f.pxPerMeter, 1)} m)` : "";
  $("imgOpacity").value = Math.round(f.imageOpacity * 100);
  $("ppm").value = round(f.pxPerMeter, 2);
  for (const id of ["imgScale", "imgScaleNum", "imgOpacity", "btnRemovePlan"]) $(id).disabled = !im;
  $("emptyHint").classList.toggle("hidden", !!im || f.cameras.length > 0 || (f.walls || []).length > 0);
}
function setImageScale(newScale) {
  const f = activeFloor();
  newScale = clamp(newScale, 0.01, 20);
  const k = newScale / f.imageScale;
  if (!isFinite(k) || k === 1) return;
  pushUndo("imgscale-" + f.id);
  // cameras and walls stay anchored to the plan
  for (const c of f.cameras) { c.x *= k; c.y *= k; }
  for (const w of f.walls || []) for (const p of w.points) { p.x *= k; p.y *= k; }
  f.imageScale = newScale;
  renderFloorSettings();
  updateCoverageStats();
  requestRender();
}

// ---------- cameras list ----------
function renderCamList() {
  const f = activeFloor();
  const ul = $("camList");
  ul.innerHTML = "";
  if (!f.cameras.length) ul.innerHTML = `<li class="muted" style="cursor:default">No cameras yet – press <b>➕ Camera</b></li>`;
  for (const c of f.cameras) {
    const li = document.createElement("li");
    li.className = c.id === selectedId ? "active" : "";
    const m = c.source === "reolink" ? findModel(c.model)?.name : "Custom";
    li.title = POWER[c.power]?.label || "";
    li.innerHTML = `<span class="dot" style="background:${esc(c.color)}"></span><span class="cname">${esc(c.label)}</span><span class="cmeta">${esc(m || "")} · ${c.hAngle}°</span>`;
    li.addEventListener("click", () => select(c.id));
    ul.appendChild(li);
  }
  renderFloors();
}

// ---------- properties panel ----------
function field(label, html) {
  return `<label>${label}${html}</label>`;
}
function numRow(k, val, min, max, step, sliderMax = max) {
  return `<div class="row"><input type="range" data-k="${k}" data-slider min="${min}" max="${sliderMax}" step="${step}" value="${val}"><input type="number" class="num" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
}

function renderProps() {
  const el = $("props");
  const wall = selectedWall();
  if (wall) return renderWallProps(el, wall);
  const cam = selectedCam();
  if (!cam) {
    el.innerHTML = `<div class="props-empty">
      <h3>Properties</h3>
      <p>Select a camera or a wall on the map to edit its properties.</p>
      <p><b>Quick help</b><br>
      <kbd>A</kbd> add camera · <kbd>Del</kbd> delete<br>
      <kbd>W</kbd> draw wall · <kbd>O</kbd> rectangular obstacle<br>
      <kbd>R</kbd>/<kbd>Q</kbd> rotate ±5° · arrows move<br>
      <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicate · <kbd>F</kbd> fit<br>
      <kbd>Ctrl</kbd>+<kbd>Z</kbd>/<kbd>Y</kbd> undo/redo<br>
      <kbd>Ctrl</kbd>+<kbd>S</kbd> save · <kbd>Ctrl</kbd>+<kbd>O</kbd> open<br>
      Mouse wheel zoom · drag empty area, middle button or <kbd>Space</kbd>+drag to pan<br>
      Drag the round handle to rotate and set range (<kbd>Shift</kbd> snaps 15°, <kbd>Alt</kbd> keeps range)</p>
      <p><b>DORI zones</b> show the distances where pixel density allows
      <span class="dori-d">Detection</span> (25 px/m), <span class="dori-o">Observation</span> (62),
      <span class="dori-r">Recognition</span> (125) and <span class="dori-i">Identification</span> (250).</p>
      <p><b>Walls &amp; obstacles</b> block the camera's line of sight: the coverage area and statistics are cut behind them.
      Uncheck <i>Blocks camera view</i> for glass, low fences or anything the camera can see through.</p>
    </div>`;
    return;
  }
  const f = activeFloor();
  const isR = cam.source === "reolink";
  const model = isR ? findModel(cam.model) : null;
  const variant = model?.variants.find((v) => v.id === cam.variant);
  const modelOptions = REOLINK_CATALOG.map((m) => `<option value="${m.slug}" ${m.slug === cam.model ? "selected" : ""}>${esc(m.name)} — ${esc(m.type)}</option>`).join("");
  const variantOptions = model ? model.variants.map((v) => `<option value="${v.id}" ${v.id === cam.variant ? "selected" : ""}>${esc(v.label)} (H ${v.h}° / V ${v.v}°)</option>`).join("") : "";
  const floorOptions = project.floors.map((fl) => `<option value="${fl.id}" ${fl.id === f.id ? "selected" : ""}>${esc(fl.name)}</option>`).join("");
  const powerOptions = Object.entries(POWER).map(([k, p]) => `<option value="${k}" ${k === cam.power ? "selected" : ""}>${p.label}</option>`).join("");

  el.innerHTML = `<section>
    <h3>Camera properties</h3>
    ${field("Label", `<input data-k="label" value="${esc(cam.label)}">`)}
    <label>Power / connection <span class="dot-inline" style="background:${esc(cam.color)}"></span>
      <select data-k="power" ${isR ? "disabled title=\"Set by the Reolink model\"" : ""}>${powerOptions}</select>
    </label>
    <label>Camera source
      <div class="seg"><button data-src="reolink" class="${isR ? "active" : ""}">Reolink catalogue</button><button data-src="custom" class="${!isR ? "active" : ""}">Custom camera</button></div>
    </label>
    ${isR ? `
      ${field("Model", `<select data-k="model">${modelOptions}</select>`)}
      ${model.variants.length > 1 ? field("Lens / view", `<select data-k="variant">${variantOptions}</select>`) : ""}
      <div class="model-card">
        <img id="modelImg" alt="${esc(model.name)}" referrerpolicy="no-referrer">
        <div class="mc-info"><b>${esc(model.name)}</b><br>${esc(model.type)}<br>
          FOV H ${variant?.h}° · V ${variant?.v}°<br>
          <a href="${productUrl(model.slug)}" target="_blank" rel="noopener">View on reolink.com ↗</a></div>
      </div>
      <div id="specWarn" class="warn"></div>` : ""}
    <label>Horizontal angle (°)${numRow("hAngle", cam.hAngle, 1, 360, 1)}</label>
    <label>Vertical angle (°)${numRow("vAngle", cam.vAngle, 1, 180, 1)}</label>
    <label>Projection length / range (m)${numRow("range", cam.range, 0.5, 500, 0.5, 60)}</label>
    <label>Direction (° clockwise from →)${numRow("rotation", cam.rotation, 0, 359, 1)}</label>
    <div class="grid2">
      ${field("Horiz. resolution (px)", `<input type="number" data-k="resolution" min="320" step="1" value="${cam.resolution}">`)}
      ${field("Floor", `<select data-k="floor">${floorOptions}</select>`)}
    </div>
  </section>
  <section>
    <h3>Mounting (vertical coverage)</h3>
    <label class="chk"><input type="checkbox" data-k="useVertical" ${cam.useVertical ? "checked" : ""}> Use height &amp; tilt to compute ground coverage</label>
    <div class="grid2">
      ${field("Mount height (m)", `<input type="number" data-k="mountHeight" min="0.1" step="0.1" value="${cam.mountHeight}">`)}
      ${field("Tilt down (°)", `<input type="number" data-k="tilt" min="0" max="90" step="1" value="${cam.tilt}">`)}
    </div>
    <div class="computed" id="computed"></div>
  </section>
  <section>
    <div class="grid2">
      ${field("X (m)", `<input type="number" data-k="xm" step="0.1" value="${round(cam.x / f.pxPerMeter, 2)}">`)}
      ${field("Y (m)", `<input type="number" data-k="ym" step="0.1" value="${round(cam.y / f.pxPerMeter, 2)}">`)}
    </div>
    ${field("Notes", `<textarea data-k="notes" rows="3" placeholder="Cabling, mounting notes…">${esc(cam.notes)}</textarea>`)}
    <div class="btn-row"><button id="btnDup">⧉ Duplicate</button><button id="btnDel" class="danger">🗑 Delete</button></div>
  </section>`;

  if (isR) loadModelImage(model);
  updateComputed();

  el.querySelectorAll("[data-src]").forEach((b) => b.addEventListener("click", () => {
    const src = b.dataset.src;
    if (src === cam.source) return;
    pushUndo();
    cam.source = src;
    if (src === "reolink") {
      cam.model = cam.model && findModel(cam.model) ? cam.model : REOLINK_CATALOG[0].slug;
      applyVariant(cam);
    }
    afterPropChange(true);
  }));
  el.querySelectorAll("[data-k]").forEach((inp) => {
    const k = inp.dataset.k;
    const evt = inp.tagName === "SELECT" || inp.type === "checkbox" ? "change" : "input";
    inp.addEventListener(evt, () => onPropInput(cam, k, inp));
  });
  $("btnDup").addEventListener("click", duplicateSelected);
  $("btnDel").addEventListener("click", deleteSelected);
}

function renderWallProps(el, wall) {
  const f = activeFloor();
  const segs = wallSegments({ walls: [{ ...wall, blocks: true }] });
  const len = segs.reduce((a, s) => a + Math.hypot(s[2] - s[0], s[3] - s[1]), 0) / f.pxPerMeter;
  el.innerHTML = `<section>
    <h3>Wall / obstacle</h3>
    ${field("Label", `<input data-w="label" value="${esc(wall.label)}">`)}
    <div class="grid2">
      ${field("Thickness (m)", `<input type="number" data-w="thickness" min="0.01" max="5" step="0.05" value="${wall.thickness ?? 0.2}">`)}
      ${field("Corners", `<input value="${wall.points.length}" disabled>`)}
    </div>
    <label class="chk"><input type="checkbox" data-w="blocks" ${wall.blocks !== false ? "checked" : ""}> Blocks camera view</label>
    <label class="chk"><input type="checkbox" data-w="closed" ${wall.closed ? "checked" : ""} ${wall.points.length < 3 ? "disabled" : ""}> Closed shape (pillar, room, furniture…)</label>
    <div class="computed">Total length: <b>${round(len, 2)} m</b> · ${segs.length} segment(s)</div>
    <p class="muted">Drag the wall to move it, drag a corner to reshape it (<kbd>Shift</kbd> snaps 15°), double-click a corner to remove it.</p>
    <div class="btn-row"><button id="btnWallDel" class="danger">🗑 Delete</button></div>
  </section>`;
  el.querySelectorAll("[data-w]").forEach((inp) => {
    const k = inp.dataset.w;
    inp.addEventListener(inp.type === "checkbox" ? "change" : "input", () => {
      pushUndo(`wall-${wall.id}-${k}`);
      if (k === "label") wall.label = inp.value;
      else if (k === "thickness") { const v = parseFloat(inp.value); if (v > 0) wall.thickness = v; }
      else if (k === "blocks") wall.blocks = inp.checked;
      else if (k === "closed") { wall.closed = inp.checked; renderWallProps(el, wall); }
      updateCoverageStats();
      requestRender();
    });
  });
  $("btnWallDel").addEventListener("click", deleteSelected);
}

function onPropInput(cam, k, inp) {
  const f = activeFloor();
  const num = parseFloat(inp.value);
  if (k === "model" || k === "variant") {
    pushUndo();
    cam[k] = inp.value;
    if (k === "model") cam.variant = null;
    applyVariant(cam);
    return afterPropChange(true);
  }
  if (k === "floor") {
    const target = project.floors.find((fl) => fl.id === inp.value);
    if (!target || target === f) return;
    pushUndo();
    f.cameras = f.cameras.filter((c) => c.id !== cam.id);
    target.cameras.push(cam);
    project.activeFloorId = target.id;
    selectedId = cam.id;
    toast(`Moved "${cam.label}" to ${target.name}`);
    return refreshAll();
  }
  pushUndo(`prop-${cam.id}-${k}`);
  switch (k) {
    case "label": case "notes": cam[k] = inp.value; break;
    case "power": setPower(cam, inp.value); return afterPropChange(true);
    case "useVertical": cam.useVertical = inp.checked; break;
    case "xm": if (!isNaN(num)) cam.x = num * f.pxPerMeter; break;
    case "ym": if (!isNaN(num)) cam.y = num * f.pxPerMeter; break;
    case "hAngle": if (num > 0) cam.hAngle = clamp(num, 1, 360); break;
    case "vAngle": if (num > 0) cam.vAngle = clamp(num, 1, 180); break;
    case "range": if (num > 0) cam.range = clamp(num, 0.1, 5000); break;
    case "rotation": if (!isNaN(num)) cam.rotation = norm360(num); break;
    case "resolution": if (num > 0) cam.resolution = num; break;
    case "mountHeight": if (num > 0) cam.mountHeight = num; break;
    case "tilt": if (!isNaN(num)) cam.tilt = clamp(num, 0, 90); break;
  }
  // keep paired slider/number inputs in sync
  document.querySelectorAll(`#props [data-k="${k}"]`).forEach((o) => { if (o !== inp && o.type !== "checkbox") o.value = inp.value; });
  afterPropChange(false);
}

function afterPropChange(rebuild) {
  if (rebuild) renderProps();
  else updateComputed();
  renderCamList();
  updateCoverageStats();
  requestRender();
}

// update panel values during canvas drag without rebuilding the DOM
function syncPropsLive() {
  const cam = selectedCam();
  if (!cam) return;
  const f = activeFloor();
  const set = (k, v) => document.querySelectorAll(`#props [data-k="${k}"]`).forEach((o) => { if (document.activeElement !== o) o.value = v; });
  set("rotation", cam.rotation);
  set("range", cam.range);
  set("hAngle", cam.hAngle);
  set("xm", round(cam.x / f.pxPerMeter, 2));
  set("ym", round(cam.y / f.pxPerMeter, 2));
  updateComputed();
}

function updateComputed() {
  const cam = selectedCam();
  const box = $("computed");
  if (!cam || !box) return;
  const g = camGeometry(cam);
  let html = "";
  if (cam.useVertical) {
    html += `Ground coverage: <b>${fmtM(g.near)}</b> → <b>${fmtM(g.far)}</b><br>`;
    html += `Blind zone under camera: <b>${fmtM(g.near)}</b><br>`;
    if (g.far < cam.range) html += `<span class="warn">Tilt limits the view to ${fmtM(g.far)} (range is ${fmtM(cam.range)}) – reduce tilt to see further.</span><br>`;
  }
  const area = sectorArea(cam);
  const vis = visibleArea(cam, activeFloor());
  html += `Effective depth: <b>${fmtM(g.effFar)}</b> · area ≈ <b>${round(vis, 1)} m²</b>`;
  if (area - vis > 0.05) html += ` <span class="warn">(${round(area - vis, 1)} m² hidden by walls)</span>`;
  html += "<br>";
  html += g.dori.map((d) => `<span class="${d.cls}">${d.name}</span> ≤ <b>${fmtM(d.dist)}</b>`).join("<br>");
  box.innerHTML = html;
  const warn = $("specWarn");
  if (warn) {
    const m = findModel(cam.model);
    const v = m?.variants.find((x) => x.id === cam.variant);
    warn.textContent = v && (v.h !== cam.hAngle || v.v !== cam.vAngle) ? `⚠ Angles differ from the model spec (H ${v.h}° / V ${v.v}°).` : "";
  }
}

async function loadModelImage(model) {
  const img = $("modelImg");
  if (!img) return;
  const placeholder = () => {
    const ph = document.createElement("div");
    ph.className = "ph";
    ph.textContent = "📷";
    img.replaceWith(ph);
  };
  let triedApi = false;
  img.onerror = async () => {
    if (triedApi) return placeholder();
    triedApi = true;
    try {
      const r = await fetch(`/api/reolink-image?slug=${encodeURIComponent(model.slug)}`);
      const j = await r.json();
      if (j.image && j.image !== img.src) { img.src = j.image; return; }
    } catch { /* fall through */ }
    placeholder();
  };
  img.src = model.image || "data:,";
}

// ---------- coverage statistics ----------
let statsTimer = null;
function updateCoverageStats() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(computeCoverageStats, 120);
}
function computeCoverageStats() {
  const f = activeFloor();
  const box = $("coverageStats");
  if (!f.cameras.length) { box.innerHTML = ""; return; }
  const im = f.imageId && images.get(f.imageId);
  const b = im ? { x0: 0, y0: 0, x1: im.w * f.imageScale, y1: im.h * f.imageScale } : contentBounds(f);
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const k = 400 / Math.max(bw, bh);
  const cw = Math.max(1, Math.round(bw * k)), ch = Math.max(1, Math.round(bh * k));
  const oc = document.createElement("canvas");
  oc.width = cw; oc.height = ch;
  const g = oc.getContext("2d", { willReadFrequently: true });
  g.globalCompositeOperation = "lighter";
  g.setTransform(k, 0, 0, k, -b.x0 * k, -b.y0 * k);
  g.fillStyle = "rgb(1,0,0)";
  const segs = wallSegments(f);
  for (const c of f.cameras) {
    const r = camRays(c, f, segs);
    ringPath(g, c, r.rays, r.near, r.eff);
    g.fill();
  }
  const data = g.getImageData(0, 0, cw, ch).data;
  let covered = 0, overlap = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] >= 1) covered++;
    if (data[i] >= 2) overlap++;
  }
  const m2px = (1 / k / f.pxPerMeter) ** 2;
  const total = cw * ch;
  const totalCam = f.cameras.reduce((a, c) => a + visibleArea(c, f, segs), 0);
  box.innerHTML = `Cameras: <b>${f.cameras.length}</b><br>
    Covered area: <b>${round(covered * m2px, 1)} m²</b>${im ? ` (<b>${round((covered / total) * 100, 1)}%</b> of plan)` : ""}<br>
    Overlapping area: <b>${round(overlap * m2px, 1)} m²</b><br>
    Sum of camera areas: ${round(totalCam, 1)} m²`;
}

// ---------- floor plan loading ----------
let pdfjsLib = null;
async function loadPdfJs() {
  if (!pdfjsLib) {
    pdfjsLib = await import("/vendor/pdfjs/pdf.min.mjs");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  }
  return pdfjsLib;
}
async function pdfToDataUrl(file) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  let pageNo = 1;
  if (pdf.numPages > 1) {
    const ans = prompt(`The PDF has ${pdf.numPages} pages. Which page should be used?`, "1");
    if (ans === null) return null;
    pageNo = clamp(parseInt(ans, 10) || 1, 1, pdf.numPages);
  }
  const page = await pdf.getPage(pageNo);
  const base = page.getViewport({ scale: 1 });
  const scale = clamp(3000 / Math.max(base.width, base.height), 1, 6);
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  return c.toDataURL("image/png");
}
const readAsDataUrl = (file) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(file);
});
const loadImage = (src) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error("Cannot decode image"));
  img.src = src;
});
async function registerImage(id, dataUrl) {
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth || 1000, h = img.naturalHeight || 1000;
  images.set(id, { dataUrl, w, h, img });
  return images.get(id);
}

async function loadPlanFile(file) {
  const f = activeFloor();
  if (f.imageId && !confirm(`Replace the plan image of "${f.name}"?`)) return;
  try {
    $("statusMode").textContent = "Loading plan…";
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const dataUrl = isPdf ? await pdfToDataUrl(file) : await readAsDataUrl(file);
    if (!dataUrl) return setMode(mode);
    const id = uid();
    await registerImage(id, dataUrl);
    pushUndo();
    f.imageId = id;
    f.imageScale = 1;
    refreshAll();
    fitView();
    toast(`Plan loaded – use "Plan size" or 📏 Calibrate to set the real scale`);
  } catch (err) {
    console.error(err);
    toast("Could not load the file: " + err.message, true);
  }
  setMode(mode);
}

// ---------- project save / open ----------
function serializeProject() {
  const used = {};
  for (const f of project.floors) {
    if (f.imageId && images.has(f.imageId)) {
      const im = images.get(f.imageId);
      used[f.imageId] = { dataUrl: im.dataUrl, w: im.w, h: im.h };
    }
  }
  return JSON.stringify({ format: "camdesign", version: 1, savedAt: new Date().toISOString(), project, images: used });
}
async function deserializeProject(text) {
  const data = JSON.parse(text);
  if (data.format !== "camdesign" || !data.project?.floors?.length) throw new Error("Not a CamDesigner project file");
  images.clear();
  for (const [id, im] of Object.entries(data.images || {})) await registerImage(id, im.dataUrl);
  project = data.project;
  project.floors = project.floors.slice(0, MAX_FLOORS);
  for (const f of project.floors) {
    f.walls = Array.isArray(f.walls) ? f.walls : [];
    for (const c of f.cameras) {
      const m = c.source === "reolink" ? findModel(c.model) : null;
      setPower(c, m ? m.power : c.power);
    }
  }
  if (!project.floors.some((f) => f.id === project.activeFloorId)) project.activeFloorId = project.floors[0].id;
  views.clear();
  undoStack.length = redoStack.length = 0;
  selectedId = null;
  dirty = false;
}
const safeName = () => (project.name || "project").replace(/[\\/:*?"<>|]+/g, "_").trim() || "project";

async function saveProject(saveAs = false) {
  const text = serializeProject();
  try {
    if (window.showSaveFilePicker) {
      if (!fileHandle || saveAs) {
        fileHandle = await window.showSaveFilePicker({
          suggestedName: safeName() + FILE_EXT,
          types: [{ description: "CamDesigner project", accept: { "application/json": [FILE_EXT] } }],
        });
      }
      const w = await fileHandle.createWritable();
      await w.write(text);
      await w.close();
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = safeName() + FILE_EXT;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    dirty = false;
    toast("Project saved");
  } catch (err) {
    if (err.name !== "AbortError") toast("Save failed: " + err.message, true);
  }
}
async function openProject() {
  if (dirty && !confirm("Discard unsaved changes and open another project?")) return;
  if (window.showOpenFilePicker) {
    try {
      const [h] = await window.showOpenFilePicker({ types: [{ description: "CamDesigner project", accept: { "application/json": [FILE_EXT, ".json"] } }] });
      await openProjectFile(await h.getFile(), h);
    } catch (err) {
      if (err.name !== "AbortError") toast("Open failed: " + err.message, true);
    }
  } else {
    $("fileProject").click();
  }
}
async function openProjectFile(file, handle = null) {
  try {
    await deserializeProject(await file.text());
    fileHandle = handle;
    refreshAll();
    fitView();
    scheduleAutosave();
    toast(`Opened "${project.name}"`);
  } catch (err) {
    toast("Open failed: " + err.message, true);
  }
}

function exportPng() {
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${safeName()} - ${activeFloor().name}.png`;
  a.click();
}

// ---------- autosave (browser storage) ----------
let autosaveTimer = null;
function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    try { localStorage.setItem(AUTOSAVE_KEY, serializeProject()); } catch { /* quota exceeded: skip */ }
  }, 800);
}

// ---------- global refresh & wiring ----------
function refreshAll() {
  $("projectName").value = project.name;
  renderFloors();
  renderFloorSettings();
  renderCamList();
  renderProps();
  updateCoverageStats();
  updateZoomLabel();
  updateHistoryButtons();
  requestRender();
}

function wireUi() {
  $("projectName").addEventListener("input", (e) => { pushUndo("pname"); project.name = e.target.value; });
  $("btnNew").addEventListener("click", () => {
    if (dirty && !confirm("Discard unsaved changes and start a new project?")) return;
    project = newProject();
    images.clear(); views.clear();
    undoStack.length = redoStack.length = 0;
    selectedId = null; fileHandle = null; dirty = false;
    localStorage.removeItem(AUTOSAVE_KEY);
    refreshAll(); fitView();
  });
  $("btnOpen").addEventListener("click", openProject);
  $("btnSave").addEventListener("click", (e) => saveProject(e.shiftKey));
  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);
  const pickPlan = () => $("filePlan").click();
  $("btnLoadPlan").addEventListener("click", pickPlan);
  $("btnLoadPlan2").addEventListener("click", pickPlan);
  $("filePlan").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) loadPlanFile(f); });
  $("fileProject").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) openProjectFile(f); });
  $("btnAddCam").addEventListener("click", () => setMode(mode === "add" ? "select" : "add"));
  const calibrate = () => setMode(mode === "calibrate" ? "select" : "calibrate");
  $("btnWall").addEventListener("click", () => setMode(mode === "wall" ? "select" : "wall"));
  $("btnRect").addEventListener("click", () => setMode(mode === "rect" ? "select" : "rect"));
  $("btnCalibrate").addEventListener("click", calibrate);
  $("btnCalibrate2").addEventListener("click", calibrate);
  $("btnZoomIn").addEventListener("click", () => zoomAt(1.25));
  $("btnZoomOut").addEventListener("click", () => zoomAt(1 / 1.25));
  $("btnFit").addEventListener("click", fitView);
  $("btnExport").addEventListener("click", exportPng);
  $("optDori").addEventListener("change", (e) => { opts.dori = e.target.checked; requestRender(); });
  $("optLabels").addEventListener("change", (e) => { opts.labels = e.target.checked; requestRender(); });
  $("optGrid").addEventListener("change", (e) => { opts.grid = e.target.checked; requestRender(); });
  $("btnAddFloor").addEventListener("click", addFloor);
  $("floorName").addEventListener("input", (e) => { pushUndo("fname-" + activeFloor().id); activeFloor().name = e.target.value; renderFloors(); });
  $("imgScale").addEventListener("input", (e) => setImageScale(e.target.value / 100));
  $("imgScaleNum").addEventListener("change", (e) => { const v = parseFloat(e.target.value); if (v > 0) setImageScale(v / 100); });
  $("imgOpacity").addEventListener("input", (e) => { pushUndo("opacity"); activeFloor().imageOpacity = e.target.value / 100; requestRender(); });
  $("ppm").addEventListener("change", (e) => {
    const v = parseFloat(e.target.value);
    if (!(v > 0)) return renderFloorSettings();
    pushUndo();
    activeFloor().pxPerMeter = v;
    renderFloorSettings(); renderProps(); updateCoverageStats(); requestRender();
  });
  $("btnRemovePlan").addEventListener("click", () => {
    const f = activeFloor();
    if (!f.imageId || !confirm("Remove the plan image from this floor? Cameras are kept.")) return;
    pushUndo();
    f.imageId = null;
    refreshAll();
  });

  // drag & drop of plans or project files
  const wrap = $("canvasWrap");
  let depth = 0;
  wrap.addEventListener("dragenter", (e) => { e.preventDefault(); depth++; $("dropOverlay").classList.add("show"); });
  wrap.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; $("dropOverlay").classList.remove("show"); } });
  wrap.addEventListener("dragover", (e) => e.preventDefault());
  wrap.addEventListener("drop", (e) => {
    e.preventDefault();
    depth = 0;
    $("dropOverlay").classList.remove("show");
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (/\.(camdesign|json)$/i.test(file.name)) {
      if (!dirty || confirm("Discard unsaved changes and open this project?")) openProjectFile(file);
    } else loadPlanFile(file);
  });

  window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
  new ResizeObserver(resize).observe($("canvasWrap"));
}

async function init() {
  project = newProject();
  const saved = localStorage.getItem(AUTOSAVE_KEY);
  if (saved) {
    try {
      await deserializeProject(saved);
      toast("Restored your last session");
    } catch {
      project = newProject();
    }
  }
  wireUi();
  setMode("select");
  resize();
  refreshAll();
  fitView();
}
init();

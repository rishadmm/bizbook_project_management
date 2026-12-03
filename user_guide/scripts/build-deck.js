/**
 * Builds user_guide/BizBook_Project_User_Guide.pptx from user_guide/screenshots (+ manifest.json).
 *
 *   NODE_PATH=<folder with node_modules for pptxgenjs, sharp, react, react-dom, react-icons> \
 *   SKILL_DIR=<pptx skill dir> node user_guide/scripts/build-deck.js
 *
 * Screenshots are cropped / downsized into a scratch cache (IMG_CACHE) and placed with numbered callouts
 * whose positions come from the element bounding boxes recorded by capture.mjs.
 */
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");
const sharp = require("sharp");
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const fi = require("react-icons/fi");

const SKILL_DIR = process.env.SKILL_DIR;
const { applyTheme } = require(path.join(SKILL_DIR, "scripts", "apply_theme.js"));
const ROOT = path.join(__dirname, "..");
const SHOTS = path.join(ROOT, "screenshots");
const OUT = path.join(ROOT, "BizBook_Project_User_Guide.pptx");
const IMG_CACHE = process.env.IMG_CACHE || "/private/tmp/claude-503/guide/img";
fs.mkdirSync(IMG_CACHE, { recursive: true });
const MANIFEST = JSON.parse(fs.readFileSync(path.join(SHOTS, "manifest.json"), "utf8"));

// ---------------------------------------------------------------- theme
const THEME = {
  name: "BizBook Project",
  headFontFace: "Calibri",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "111827", lt1: "FFFFFF", dk2: "1F2937", lt2: "F6F7FB",
    accent1: "635BFF", accent2: "16A34A", accent3: "D97706", accent4: "DC2626", accent5: "8B85FF", accent6: "64748B",
    hlink: "635BFF", folHlink: "64748B",
  },
};
const VIOLET = "635BFF", DARK = "111827", LIGHT = "F6F7FB", GREEN = "16A34A", AMBER = "D97706", RED = "DC2626", SLATE = "64748B";
const TINT = "EDEBFF";

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.theme = { headFontFace: "Calibri", bodyFontFace: "Calibri" };
pres.title = "BizBook Project - User Guide";
pres.author = "BizBook Project";
pres.company = "Al Noor Infrastructure LLC (demo)";
const C = pres.SchemeColor;
const SW = 13.333, SH = 7.5;

const shadow = () => ({ type: "outer", color: "111827", opacity: 0.16, blur: 10, offset: 3, angle: 90 });

pres.defineSlideMaster({
  title: "LIGHT",
  background: { color: LIGHT },
  objects: [
    { text: { text: "BizBook Project  ·  User Guide", options: { x: 0.55, y: 7.08, w: 5, h: 0.28, fontSize: 11, color: C.accent6, margin: 0, isTextBox: true } } },
    { placeholder: { options: { name: "title", type: "title", x: 0.55, y: 0.3, w: 12.2, h: 0.75, fontSize: 30, bold: true, color: C.text1, align: "left", valign: "middle", margin: 0 }, text: "" } },
  ],
  slideNumber: { x: 12.1, y: 7.08, w: 0.7, h: 0.28, fontSize: 11, color: C.accent6, align: "right", margin: 0 },
});
pres.defineSlideMaster({
  title: "DARK",
  background: { color: DARK },
  objects: [
    { text: { text: "BizBook Project  ·  User Guide", options: { x: 0.55, y: 7.08, w: 5, h: 0.28, fontSize: 11, color: "9CA3AF", margin: 0, isTextBox: true } } },
    { placeholder: { options: { name: "title", type: "title", x: 1.9, y: 1.35, w: 10.4, h: 1.0, fontSize: 44, bold: true, color: C.background1, align: "left", valign: "middle", margin: 0 }, text: "" } },
  ],
  slideNumber: { x: 12.1, y: 7.08, w: 0.7, h: 0.28, fontSize: 11, color: "9CA3AF", align: "right", margin: 0 },
});
pres.defineSlideMaster({
  title: "COVER",
  background: { color: DARK },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 1.9, y: 1.35, w: 6.4, h: 1.0, fontSize: 48, bold: true, color: C.background1, align: "left", valign: "middle", margin: 0 }, text: "" } },
  ],
});

// ---------------------------------------------------------------- helpers
const reg = {}; // key -> slide number (for the demo script cross references)
let slideNo = 0;
let currentSection = "Intro";
function newSlide(layout, key) {
  const s = pres.addSlide({ masterName: layout, sectionTitle: currentSection });
  slideNo += 1;
  if (key) reg[key] = slideNo;
  return s;
}
function section(title) { currentSection = title; pres.addSection({ title }); }
function T(slide, text, o = {}) { slide.addText(text, { margin: 0, isTextBox: true, valign: "top", ...o }); }

function numCircle(slide, n, x, y, d = 0.34, o = {}) {
  slide.addText(String(n), {
    shape: pres.ShapeType.ellipse, x, y, w: d, h: d, align: "center", valign: "middle", margin: 0,
    fontSize: o.fontSize || Math.round(d * 34), bold: true, color: o.color || C.background1,
    fill: { color: o.fill || C.accent1 }, line: { color: o.line || C.background1, width: o.lineW ?? 1.5 }, shadow: o.noShadow ? undefined : shadow(),
    objectName: "Step " + n,
  });
}
function arrow(slide, x1, y1, x2, y2, color = SLATE, w = 1.75) {
  slide.addShape(pres.ShapeType.line, {
    x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1),
    flipH: x2 < x1, flipV: y2 < y1, line: { color, width: w, endArrowType: "triangle" },
  });
}
function chip(slide, text, x, y, w, h, o = {}) {
  slide.addText(text, {
    shape: pres.ShapeType.roundRect, rectRadius: o.radius ?? 0.12, x, y, w, h, align: o.align || "center", valign: "middle", margin: o.margin ?? 0.05,
    fontSize: o.fontSize || 12, bold: o.bold ?? false, color: o.color || C.text1, fill: { color: o.fill || TINT }, line: o.line ? { color: o.line, width: 1 } : { type: "none" },
    shadow: o.shadow ? shadow() : undefined, objectName: o.name,
  });
}
function card(slide, x, y, w, h, o = {}) {
  slide.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: o.radius ?? 0.12, fill: { color: o.fill || C.background1 }, line: o.line ? { color: o.line, width: 1 } : { color: "E5E7EB", width: 0.75 }, shadow: o.noShadow ? undefined : shadow(), objectName: o.name });
}
function iconPng(Comp, color, size = 256) {
  const svg = ReactDOMServer.renderToStaticMarkup(React.createElement(Comp, { color: "#" + color, size: String(size) }));
  return sharp(Buffer.from(svg)).png().toBuffer().then((b) => "image/png;base64," + b.toString("base64"));
}
async function iconCircle(slide, Comp, x, y, d, fill = VIOLET, iconColor = "FFFFFF") {
  slide.addShape(pres.ShapeType.ellipse, { x, y, w: d, h: d, fill: { color: fill }, line: { type: "none" }, shadow: shadow() });
  const data = await iconPng(Comp, iconColor);
  slide.addImage({ data, x: x + d * 0.27, y: y + d * 0.27, w: d * 0.46, h: d * 0.46, altText: "icon" });
}

// ---------------------------------------------------------------- screenshots
const imgCache = new Map();
async function prepImage(name, crop) {
  const e = MANIFEST[name];
  const file = e ? path.join(SHOTS, e.file) : path.join(SHOTS, name);
  const meta = await sharp(file).metadata();
  const full = e ? { x: 0, y: 0, w: e.w, h: e.h } : { x: 0, y: 0, w: meta.width, h: meta.height };
  const cr = crop || full;
  const k = name + JSON.stringify(cr);
  if (imgCache.has(k)) return imgCache.get(k);
  const sc = meta.width / full.w; // px per css px
  const out = path.join(IMG_CACHE, name.replace(/\W/g, "_") + "_" + [cr.x, cr.y, cr.w, cr.h].join("_") + ".jpg");
  const targetW = Math.min(1900, Math.round(cr.w * sc));
  await sharp(file).extract({ left: Math.round(cr.x * sc), top: Math.round(cr.y * sc), width: Math.round(cr.w * sc), height: Math.round(cr.h * sc) })
    .resize({ width: targetW }).jpeg({ quality: 84 }).toFile(out);
  const r = { path: out, cr, callouts: e ? e.callouts : [], full };
  imgCache.set(k, r);
  return r;
}
function autoCrop(e, aspect, minW) {
  const cs = e.callouts.filter((c) => c.y + c.h > 0 && c.y < e.h - 8 && c.x < e.w - 4);
  if (!cs.length) return { x: 250, y: 60, w: 1190, h: 714 };
  let x0 = Math.min(...cs.map((c) => c.x)) - 60, y0 = Math.min(...cs.map((c) => c.y)) - 70;
  let x1 = Math.max(...cs.map((c) => c.x + Math.min(c.w, e.w - c.x))) + 60, y1 = Math.max(...cs.map((c) => c.y + Math.min(c.h, e.h - c.y))) + 60;
  x0 = Math.max(250, x0); y0 = Math.max(0, y0); x1 = Math.min(e.w, x1); y1 = Math.min(e.h, y1);
  let w = Math.max(x1 - x0, minW), h = y1 - y0, cx = (x0 + x1) / 2;
  if (w / h < aspect) w = h * aspect; else h = w / aspect;
  if (w > e.w - 250) { w = e.w - 250; h = w / aspect; }
  if (h > e.h) { h = e.h; w = h * aspect; }
  let x = Math.min(Math.max(250, cx - w / 2), e.w - w), y = Math.min(Math.max(0, y0), e.h - h);
  return { x: Math.floor(x), y: Math.floor(y), w: Math.floor(w), h: Math.floor(h) };
}
const MAIN = { x: 250, y: 60, w: 1190, h: 714 }; // content area without the staff sidebar, 5:3
const CROPS = {};
const CROPFOR = (n) => CROPS[n];

/** place a framed screenshot + callouts; returns {x,y,w,h, shown:[origN...]} ; extraCallouts override manifest ones */
async function placeShot(slide, name, box, o = {}) {
  let crop = o.crop || CROPFOR(name);
  if ((crop === MAIN || !crop) && MANIFEST[name]) crop = autoCrop(MANIFEST[name], box.w / box.h, o.minW || 700);
  const im = await prepImage(name, crop);
  const cr = im.cr;
  const s = Math.min(box.w / cr.w, box.h / cr.h);
  const w = cr.w * s, h = cr.h * s;
  const x = box.x + (o.center === false ? 0 : (box.w - w) / 2), y = box.y;
  slide.addShape(pres.ShapeType.roundRect, { x: x - 0.07, y: y - 0.07, w: w + 0.14, h: h + 0.14, rectRadius: 0.06, fill: { color: C.background1 }, line: { color: "D9DCE6", width: 0.75 }, shadow: shadow(), objectName: "Frame " + name });
  slide.addImage({ path: im.path, x, y, w, h, altText: o.alt || ("Screenshot: " + name.replace(/_/g, " ")) });
  const src = o.callouts || im.callouts;
  const shown = [];
  for (const c of src) {
    if (o.only && !o.only.includes(c.n)) continue;
    const bx = c.x - cr.x, by = c.y - cr.y;
    if (bx < -2 || by < -2 || bx + Math.min(c.w, 4) > cr.w || by + Math.min(c.h, 4) > cr.h) continue; // outside the crop
    const px = x + bx * s, py = y + by * s, pw = Math.min(c.w, cr.w - bx) * s, ph = Math.min(c.h, cr.h - by) * s;
    shown.push({ c, px, py, pw, ph });
  }
  shown.forEach((q, i) => {
    const { c, px, py, pw, ph } = q;
    if (pw < w * 0.62 && ph < h * 0.5) {
      slide.addShape(pres.ShapeType.roundRect, { x: px - 0.02, y: py - 0.02, w: pw + 0.04, h: ph + 0.04, rectRadius: 0.05, fill: { type: "none" }, line: { color: C.accent1, width: 1.75 }, objectName: "Highlight " + (i + 1) });
    }
    const d = 0.3, rr = d / 2;
    let cx, cy;
    switch (c.anchor) {
      case "l": cx = px - 0.2; cy = py + ph / 2; break;
      case "r": cx = px + pw + 0.2; cy = py + ph / 2; break;
      case "t": cx = px + Math.min(0.22, pw / 2); cy = py - 0.04; break;
      case "b": cx = px + pw / 2; cy = py + ph + 0.16; break;
      case "tr": cx = px + pw; cy = py; break;
      case "c": cx = px + pw / 2; cy = py + ph / 2; break;
      default: cx = px; cy = py;
    }
    cx = Math.max(x + rr + 0.02, Math.min(x + w - rr - 0.02, cx));
    cy = Math.max(y + rr + 0.02, Math.min(y + h - rr - 0.02, cy));
    numCircle(slide, i + 1, cx - rr, cy - rr, d, { fontSize: 12 });
    q.num = i + 1;
  });
  return { x, y, w, h, shown: shown.map((q) => q.c.n) };
}

/** caption rows keyed by original callout number; renders only captions of the callouts that were placed */
function captionsFor(slide, caps, shown, x, y, w, o = {}) {
  const rows = shown.map((n) => caps[n - 1]).filter(Boolean);
  const fs = o.fontSize || 17;
  const rowH = o.rowH || 0.92;
  rows.forEach((txt, i) => {
    const yy = y + i * rowH;
    numCircle(slide, i + 1, x, yy, 0.38, { fontSize: 14 });
    T(slide, txt, { x: x + 0.52, y: yy - 0.02, w: w - 0.52, h: rowH - 0.1, fontSize: fs, color: C.text1, valign: "top", paraSpaceAfter: 0 });
  });
}

async function singleStep(sectionKey, key, title, shotName, caps, notes, o = {}) {
  const s = newSlide("LIGHT", key);
  s.addText(title, { placeholder: "title" });
  const r = await placeShot(s, shotName, { x: 0.6, y: 1.32, w: o.imgW || 8.55, h: o.imgH || 5.45 }, { ...o, center: false });
  captionsFor(s, caps, r.shown, 9.6, 1.45, 3.2, { fontSize: o.capSize || 17 });
  if (notes) s.addNotes(notes);
  return s;
}
async function dualStep(key, title, L, R, notes) {
  const s = newSlide("LIGHT", key);
  s.addText(title, { placeholder: "title" });
  const bw = 5.95, bh = 3.55, by = 1.3;
  for (const [i, side] of [L, R].entries()) {
    const x = i === 0 ? 0.6 : 6.78;
    const r = await placeShot(s, side.name, { x, y: by, w: bw, h: bh }, { crop: side.crop });
    // heading chip + captions under the image
    const rows = r.shown.map((n) => side.caps[n - 1]).filter(Boolean);
    const cy = by + r.h + 0.32;
    rows.forEach((txt, k) => {
      const yy = cy + k * Math.min(0.55, (6.85 - cy) / Math.max(rows.length, 1));
      numCircle(s, k + 1, x, yy, 0.34, { fontSize: 13 });
      T(s, txt, { x: x + 0.46, y: yy + 0.02, w: bw - 0.5, h: 0.45, fontSize: 15, color: C.text1, valign: "top" });
    });
  }
  if (notes) s.addNotes(notes);
  return s;
}

// ---------------------------------------------------------------- dividers + mini map
const MAP = [
  { id: "A", name: "Settings", lane: 0 }, { id: "B", name: "Users &\nroles", lane: 0 }, { id: "C", name: "Approvals", lane: 0 },
  { id: "D", name: "Clients", lane: 1 }, { id: "E", name: "Tenders", lane: 1 },
  { id: "F", name: "Projects", lane: 2 }, { id: "G", name: "Suppliers", lane: 2 }, { id: "H", name: "Assign\nwork", lane: 2 }, { id: "I", name: "Supplier\ntenders", lane: 2 }, { id: "J", name: "Supplier\nportal", lane: 2 },
  { id: "K", name: "Invoices\n& pay", lane: 3 }, { id: "L", name: "Completion", lane: 3 }, { id: "M", name: "Client\nportal", lane: 3 }, { id: "N", name: "Dashboard\n& map", lane: 3 }, { id: "O", name: "Email\noutbox", lane: 3 },
];
const LANES = ["SET-UP (once)", "SELL", "DELIVER", "GET PAID & REPORT"];
function miniMap(s, active) {
  const step = 0.79, gap = 0.4, d = 0.44;
  const total = 14 * step + 3 * gap;
  let x = (SW - total) / 2 - 0.0;
  const y = 5.55;
  let prevLane = 0; const laneBounds = {};
  const pos = [];
  MAP.forEach((m, i) => {
    if (i > 0 && m.lane !== prevLane) x += gap;
    prevLane = m.lane; pos.push(x);
    laneBounds[m.lane] = laneBounds[m.lane] || { a: x, b: x };
    laneBounds[m.lane].b = x;
    x += step;
  });
  LANES.forEach((ln, li) => {
    const b = laneBounds[li];
    T(s, ln, { x: b.a - 0.1, y: y - 0.62, w: b.b - b.a + d + 0.2, h: 0.28, fontSize: 11, bold: true, color: "9CA3AF", align: "center", charSpacing: 1 });
    s.addShape(pres.ShapeType.line, { x: b.a, y: y - 0.3, w: b.b - b.a + d, h: 0, line: { color: "374151", width: 1.25 } });
  });
  MAP.forEach((m, i) => {
    const on = active.includes(m.id);
    if (i < MAP.length - 1 && MAP[i + 1].lane === m.lane) s.addShape(pres.ShapeType.line, { x: pos[i] + d, y: y + d / 2, w: step - d, h: 0, line: { color: "374151", width: 1.25 } });
    const dd = on ? d + 0.1 : d;
    s.addText(m.id, { shape: pres.ShapeType.ellipse, x: pos[i] - (dd - d) / 2, y: y - (dd - d) / 2, w: dd, h: dd, align: "center", valign: "middle", margin: 0, fontSize: on ? 17 : 14, bold: true, color: on ? C.background1 : "9CA3AF", fill: { color: on ? C.accent1 : "1F2937" }, line: on ? { color: C.background1, width: 2 } : { color: "4B5563", width: 1 }, shadow: on ? shadow() : undefined, objectName: "Map " + m.id });
    T(s, m.name, { x: pos[i] - (step - d) / 2 + 0.02, y: y + 0.62, w: step - 0.04, h: 0.4, fontSize: 10, bold: on, color: on ? C.background1 : "9CA3AF", align: "center" });
  });
}
function divider(key, ids, letter, title, blurb, steps, notes) {
  section(letter + " · " + title);
  const s = newSlide("DARK", key);
  s.addText(title, { placeholder: "title" });
  s.addText(letter, { shape: pres.ShapeType.ellipse, x: 0.7, y: 1.28, w: 1.0, h: 1.0, align: "center", valign: "middle", margin: 0, fontSize: 40, bold: true, color: C.background1, fill: { color: C.accent1 }, line: { color: C.background1, width: 2.5 }, shadow: shadow(), objectName: "Section letter" });
  T(s, blurb, { x: 1.9, y: 2.45, w: 9.8, h: 0.9, fontSize: 22, color: "C9CCF5" });
  chip(s, steps, 1.9, 3.55, 4.2, 0.4, { fontSize: 14, bold: true, fill: "1F2937", color: "C9CCF5", line: "4B5563" });
  miniMap(s, ids);
  if (notes) s.addNotes(notes);
  return s;
}

// ---------------------------------------------------------------- graphics
function chain(s, steps, x0, y, total, o = {}) {
  const n = steps.length, stepW = total / n, d = o.d || 0.62;
  steps.forEach((st, i) => {
    const cx = x0 + stepW * i + stepW / 2;
    if (i < n - 1) arrow(s, cx + d / 2 + 0.05, y + d / 2, cx + stepW - d / 2 - 0.05, y + d / 2, SLATE, 2);
    numCircle(s, (o.start || 0) + i + 1, cx - d / 2, y, d, { fontSize: 20, fill: st.fill });
    T(s, st.label, { x: cx - stepW / 2 + 0.05, y: y + d + 0.15, w: stepW - 0.1, h: 0.62, fontSize: o.labelSize || 16, bold: true, color: C.text1, align: "center" });
    if (st.sub) T(s, st.sub, { x: cx - stepW / 2 + 0.08, y: y + d + 0.78, w: stepW - 0.16, h: 0.8, fontSize: o.subSize || 13, color: C.accent6, align: "center" });
  });
}

// ================================================================ BUILD
async function main() {
  // --------------------------------------------------- 1 cover
  section("Intro");
  {
    const s = newSlide("COVER", "cover");
    s.addText("BizBook Project", { placeholder: "title" });
    // override the title position for the cover
    s.addText("User Guide", { x: 1.9, y: 2.3, w: 7, h: 0.8, fontSize: 36, color: "C9CCF5", margin: 0, isTextBox: true, bold: true });
    s.addText("Tender → Project → Subcontract → Payment", { x: 1.9, y: 3.2, w: 6.4, h: 0.5, fontSize: 20, color: C.background1, margin: 0, isTextBox: true });
    s.addText("Demo company: Al Noor Infrastructure LLC · UAE and Oman", { x: 1.9, y: 3.85, w: 6.4, h: 0.4, fontSize: 15, color: "9CA3AF", margin: 0, isTextBox: true });
    const names = ["Set up", "Sell", "Deliver", "Get paid"];
    names.forEach((n, i) => {
      const x = 1.9 + i * 1.65;
      if (i < 3) arrow(s, x + 0.62, 5.62, x + 1.25, 5.62, "6B7280", 2);
      numCircle(s, i + 1, x + 0.0, 5.3, 0.62, { fontSize: 22 });
      T(s, n, { x: x - 0.25, y: 6.0, w: 1.15, h: 0.35, fontSize: 14, color: "C9CCF5", align: "center", bold: true });
    });
    const im = await prepImage("n1_dashboard", { x: 250, y: 0, w: 1190, h: 760 });
    s.addShape(pres.ShapeType.roundRect, { x: 8.55, y: 1.45, w: 4.4, h: 2.84 + 0.14, rectRadius: 0.08, fill: { color: C.background1 }, line: { type: "none" }, shadow: shadow() });
    s.addImage({ path: im.path, x: 8.62, y: 1.52, w: 4.26, h: 4.26 * 760 / 1190, altText: "Executive dashboard screenshot" });
    s.addNotes("Welcome. This guide walks the golden order: set up once, sell, deliver through subcontractors, get paid and report. Every screen shown is the real application with demo data.");
  }

  // --------------------------------------------------- 2 big picture
  {
    const s = newSlide("LIGHT", "bigpicture");
    s.addText("The big picture: do things in this order", { placeholder: "title" });
    const lanes = [
      { name: "SET-UP · once", tint: "EEF0F6", head: SLATE, items: ["Company, countries & FX", "Departments", "Users & roles", "Approval workflows", "Supplier categories & docs"], nums: [1, 2, 3, 4, 5], note: "Sections A, B, C, G" },
      { name: "SELL", tint: TINT, head: VIOLET, items: ["Client", "Tender", "Budget / BOQ", "Approve & submit", "Won → Project"], nums: [6, 7, 8, 9, 10], note: "Lost → Loss analysis · Sections D, E" },
      { name: "DELIVER", tint: "E6F6EC", head: GREEN, items: ["Stages, sub-projects & map", "Assign directly  (12a)", "Float supplier tender  (12b)", "Supplier posts progress", "Verify progress"], nums: [11, "12a", "12b", 13, 14], note: "Sections F, G, H, I, J" },
      { name: "GET PAID & REPORT", tint: "FDF1DD", head: AMBER, items: ["Invoice → certify → approve → pay", "Completion certificate", "Client portal", "Dashboard & Live Ops Map", "Approvals inbox (all along)"], nums: [15, 16, 17, 18, 19], note: "Sections K to O" },
    ];
    const lw = 2.95, gap = 0.15, x0 = 0.54;
    lanes.forEach((ln, li) => {
      const x = x0 + li * (lw + gap);
      s.addShape(pres.ShapeType.roundRect, { x, y: 1.25, w: lw, h: 5.65, rectRadius: 0.12, fill: { color: ln.tint }, line: { type: "none" }, objectName: "Lane " + ln.name });
      s.addText(ln.name, { shape: pres.ShapeType.roundRect, rectRadius: 0.1, x: x + 0.15, y: 1.38, w: lw - 0.3, h: 0.42, align: "center", valign: "middle", margin: 0, fontSize: 14, bold: true, color: C.background1, fill: { color: ln.head }, line: { type: "none" } });
      ln.items.forEach((it, i) => {
        const y = 1.98 + i * 0.84;
        card(s, x + 0.15, y, lw - 0.3, 0.7, { radius: 0.1 });
        const nn = ln.nums[i];
        s.addText(String(nn), { shape: pres.ShapeType.ellipse, x: x + 0.24, y: y + 0.14, w: 0.42, h: 0.42, align: "center", valign: "middle", margin: 0, fontSize: String(nn).length > 2 ? 11 : 15, bold: true, color: C.background1, fill: { color: C.accent1 }, line: { color: C.background1, width: 1.25 } });
        T(s, it, { x: x + 0.78, y, w: lw - 1.05, h: 0.7, fontSize: 14, bold: true, color: C.text1, valign: "middle" });
      });
      T(s, ln.note, { x: x + 0.15, y: 6.28, w: lw - 0.3, h: 0.5, fontSize: 12, color: SLATE, align: "center", valign: "middle" });
      if (li < 3) s.addShape(pres.ShapeType.rightArrow, { x: x + lw - 0.02, y: 3.8, w: gap + 0.04, h: 0.36, fill: { color: C.accent1 }, line: { type: "none" } });
    });
    s.addNotes("Read the lanes left to right. The numbers are the golden order. If you are ever unsure what to enter first, come back to this page. Set-up happens once. Sell turns a client enquiry into a won project. Deliver gives every stage of the project to a subcontractor. Get paid closes the loop, and the approvals inbox runs all along.");
  }

  // --------------------------------------------------- 3 who uses what
  {
    const s = newSlide("LIGHT", "who");
    s.addText("Who uses what: three portals", { placeholder: "title" });
    const cards = [
      { icon: fi.FiBriefcase, title: "Staff app", url: "/login", pts: ["Sell, plan and control projects", "Approve, certify and pay", "Role + country decides the menu"], login: "admin@alnoor.demo", pw: "Admin@12345", fill: VIOLET },
      { icon: fi.FiTruck, title: "Subcontractor portal", url: "/p/<slug>   ·   /suppliers", pts: ["Register and bid on tenders", "Post progress and invoices", "Track payments and certificates"], login: "bilal.siddiqui@gulftrenchcabl-demo.ae", pw: "Portal@123", fill: GREEN },
      { icon: fi.FiMonitor, title: "Client portal", url: "/c/<slug>", pts: ["Read-only view of own projects", "Live map, photos and reports", "No costs unless switched on"], login: "khalid.mansoori@rta-demo.ae", pw: "Portal@123", fill: AMBER },
    ];
    const cw = 3.95, gap = 0.2, x0 = 0.54;
    for (let i = 0; i < 3; i++) {
      const c = cards[i], x = x0 + i * (cw + gap);
      card(s, x, 1.3, cw, 5.55, { radius: 0.14 });
      await iconCircle(s, c.icon, x + 0.3, 1.55, 0.86, c.fill);
      T(s, c.title, { x: x + 1.3, y: 1.62, w: cw - 1.45, h: 0.75, fontSize: 21, bold: true, color: C.text1, valign: "middle" });
      chip(s, c.url, x + 0.3, 2.65, cw - 0.6, 0.42, { fontSize: 14, bold: true, fill: TINT, color: C.accent1 });
      c.pts.forEach((p, k) => {
        numCircle(s, k + 1, x + 0.3, 3.35 + k * 0.7, 0.34, { fontSize: 13, noShadow: true });
        T(s, p, { x: x + 0.78, y: 3.35 + k * 0.7 - 0.02, w: cw - 1.05, h: 0.5, fontSize: 15, color: C.text1, valign: "middle" });
      });
      s.addShape(pres.ShapeType.roundRect, { x: x + 0.25, y: 5.6, w: cw - 0.5, h: 1.05, rectRadius: 0.1, fill: { color: DARK }, line: { type: "none" } });
      T(s, "DEMO LOGIN", { x: x + 0.45, y: 5.68, w: 2, h: 0.25, fontSize: 10, bold: true, color: "9CA3AF", charSpacing: 1 });
      T(s, c.login, { x: x + 0.45, y: 5.93, w: cw - 0.9, h: 0.3, fontSize: 13, bold: true, color: C.background1 });
      T(s, c.pw, { x: x + 0.45, y: 6.25, w: cw - 0.9, h: 0.3, fontSize: 13, color: "C9CCF5" });
    }
    s.addNotes("Three separate doors. Staff use the main app. Each subcontractor has its own portal with its own login, and each client has a read-only portal. Sessions never mix: a supplier cannot open the staff app. Demo logins for any other staff member: first.last@alnoor.demo with Password@123.");
  }

  // --------------------------------------------------- 4 master data checklist
  {
    const s = newSlide("LIGHT", "checklist");
    s.addText("Do these first, once: the master-data checklist", { placeholder: "title" });
    const rows = [
      ["Company, countries & FX", "Settings → Countries / Currencies", "everything: currency, VAT, document prefix"],
      ["Departments", "Settings → Departments", "tender sections and approvers"],
      ["Users & roles", "Admin → Users / Roles", "approvers, project managers, country access"],
      ["Approval workflows", "Admin → Approval workflows", "submit for approval (tender, invoice, award)"],
      ["Supplier categories & document types", "Subcontractors → Categories / Document types", "supplier registration"],
      ["Client", "Clients → New client", "Tender"],
      ["Approved supplier", "Subcontractors → Registrations", "Assignment and Tender bid"],
    ];
    rows.forEach((r, i) => {
      const y = 1.3 + i * 0.8;
      card(s, 0.55, y, 12.25, 0.68, { radius: 0.1 });
      numCircle(s, i + 1, 0.72, y + 0.15, 0.38, { fontSize: 14 });
      s.addShape(pres.ShapeType.roundRect, { x: 1.28, y: y + 0.19, w: 0.3, h: 0.3, rectRadius: 0.05, fill: { color: C.background1 }, line: { color: C.accent1, width: 2 } });
      T(s, r[0], { x: 1.78, y, w: 3.7, h: 0.68, fontSize: 16, bold: true, color: C.text1, valign: "middle" });
      chip(s, r[1], 5.55, y + 0.14, 3.55, 0.4, { fontSize: 12, fill: TINT, color: C.accent1, bold: true });
      arrow(s, 9.2, y + 0.34, 9.6, y + 0.34, SLATE, 1.75);
      T(s, "needed before:  " + r[2], { x: 9.72, y, w: 3.0, h: 0.68, fontSize: 12.5, color: SLATE, valign: "middle" });
    });
    s.addNotes("This is the answer to which master do I update first. Work down the list once per company. Country, departments, users and approval workflows are the foundation. A client must exist before you can create a tender. A supplier must be approved before you can assign work or invite it to bid.");
  }

  // ===================================================== A Settings
  divider("divA", ["A"], "A", "Settings", "Company, countries, currencies and departments.", "Golden order steps 1 and 2", "Admin only. Countries carry currency, VAT, document prefix and approval limit.");
  CROPS.a3_countries = { x: 250, y: 330, w: 1190, h: 714 > 570 ? 570 : 714 }; // refined after render
  await dualStep("A1", "Countries, currencies and USD rates",
    { name: "a3_countries", crop: { x: 250, y: 60, w: 1190, h: 714 }, caps: ["Each country is one legal entity", "Prefix keeps numbers apart (OM-)", "Edit tax, VAT and approval limit"] },
    { name: "a4_fx", crop: { x: 250, y: 60, w: 1190, h: 714 }, caps: ["Rate history: USD per 1 unit", "Type the new rate", "Add rate. History is never rewritten", "Re-value old rows (audited)"] },
    "Settings holds one company with two countries. UAE uses AED, Oman uses OMR, and both report in USD. Add a rate here and every new money row locks that rate.");
  await dualStep("A2", "Country switcher and departments",
    { name: "a1_country_switcher", crop: { x: 500, y: 0, w: 940, h: 565 }, caps: ["Country switcher in the top bar", "Pick UAE or Oman"] },
    { name: "a6_departments", crop: { x: 250, y: 60, w: 1190, h: 714 }, caps: ["Add department", "Name, code and head", "Edit or delete"] },
    "Everything you see belongs to the active country. Users only see countries they are granted.");

  // ===================================================== B Users
  divider("divB", ["B"], "B", "Users, roles & permissions", "Who can see and do what, in which country.", "Golden order step 3", "Roles are permission matrices. Country access is set per user.");
  await dualStep("B1", "Create a user and give country access",
    { name: "b1_users", crop: MAIN, caps: ["New user", "Filter by role", "Open a user"] },
    { name: "b2_user_new", crop: MAIN, caps: ["Full name and e-mail (the login)", "Role decides the permissions", "Tick the countries", "Create user: password shown once"] },
    "The temporary password is shown once. The user must choose a new one at first sign-in.");
  await dualStep("B2", "Role matrix and audit log",
    { name: "b6_role_matrix", crop: MAIN, caps: ["One column per action", "One row per module", "Menu preview for this role"] },
    { name: "b7_audit", crop: MAIN, caps: ["Filter by user", "Filter by event", "Apply filter"] },
    "Every change is recorded in the audit log: who, what and when.");

  // ===================================================== C Approvals
  divider("divC", ["C"], "C", "Approval workflows", "Who must approve what, level by level.", "Golden order step 4 · Inbox step 19", "Workflows apply to new requests. Open requests keep the levels they started with.");
  await singleStep("C", "C1", "Design a workflow: levels and approvers", "c2_workflow_levels", ["Document type it applies to", "Add a level", "Move a level up or down", "Save workflow"],
    "Pick the document type, add levels in order, choose the approver type (role, department head, user) and the minimum amount for each level.");
  await dualStep("C2", "Approvals inbox and the approval panel",
    { name: "c4_inbox", crop: MAIN, caps: ["Pending for me", "Open the document"] },
    { name: "c5_tender_approvals_tab", crop: MAIN, caps: ["Approval panel on the document", "Level 2 waits for level 1"] },
    "Approvers can approve, return for changes or reject, always with a comment. The inbox is also reachable from the dashboard.");

  // ===================================================== D Clients
  divider("divD", ["D"], "D", "Clients", "The customers you tender to.", "Golden order step 6", "A client must exist before a tender can be created.");
  await dualStep("D1", "Add a client",
    { name: "d1_clients", crop: MAIN, caps: ["New client", "Search clients"] },
    { name: "d2_client_new", crop: MAIN, caps: ["Client name", "Contact person", "E-mail", "Save client"] },
    "A client needs only a name to start. You can add contacts later.");
  await singleStep("D", "D2", "Give the client a portal login", "d5_client_portal_access", ["Portal address (slug)", "Show financials: on or off", "Add portal user", "Open portal as the client"],
    "The portal address is editable. Switch visibility of subcontractor names and financials per client. Credentials are shown once.");

  // ===================================================== E Tenders
  divider("divE", ["E"], "E", "Tenders (sales)", "From enquiry to won or lost.", "Golden order steps 7 to 10", "Show the status chain first, then the tabs.");
  {
    const s = newSlide("LIGHT", "Echain");
    s.addText("A tender moves through these statuses", { placeholder: "title" });
    chain(s, [
      { label: "Draft", sub: "New tender created" }, { label: "In preparation", sub: "Departments and budget" },
      { label: "Under review", sub: "Approval workflow" }, { label: "Approved", sub: "Ready to send" },
      { label: "Submitted", sub: "With the client" }, { label: "Negotiation", sub: "Revisions R1, R2" },
      { label: "Won / Lost", sub: "Won creates the project", fill: C.accent2 },
    ], 0.55, 2.0, 12.25, { d: 0.7 });
    chip(s, "Won  → project is created from the final revision", 1.0, 5.2, 5.3, 0.55, { fontSize: 15, bold: true, fill: "DDF3E4", color: GREEN });
    chip(s, "Lost  → loss analysis and lessons learned", 6.7, 5.2, 5.3, 0.55, { fontSize: 15, bold: true, fill: "FBE0E0", color: RED });
    chip(s, "Side exits at any step:  No bid  ·  Cancelled", 3.2, 6.1, 6.9, 0.5, { fontSize: 14, fill: "E5E7EB", color: SLATE });
    s.addNotes("This is the same stepper you see at the top of every tender. Each step is logged. Submit for approval happens between preparation and approved. Winning asks for a final approval and then creates the project, with budget lines and stages copied from the tender.");
  }
  await singleStep("E", "E1", "Create a tender", "e3_tender_new", ["Title of the tender", "Client (must exist first)", "Estimated value", "Submission deadline", "Create tender"],
    "Creating a tender also creates revision R0 and seven department sections.");
  await dualStep("E2", "Overview and department sections",
    { name: "e4_tender_overview_draft", crop: MAIN, caps: ["Tabs: one per step", "Start preparation", "Departments tab"] },
    { name: "e5b_departments", crop: MAIN, caps: ["Assign each department", "Status per section", "Add a section"] },
    "Each department contributes its section: technical, execution, manpower, materials, commercial, HSE and management.");
  await singleStep("E", "E3", "Budget / BOQ: cost lines and markup", "e6_budget", ["Bulk markup on all lines", "Margin % per line (reason logged)", "Import a BOQ from CSV", "Add a cost line"],
    "Costs are grouped by category. Every margin change asks for a reason and is logged.");
  await dualStep("E4", "Approvals and negotiation revisions",
    { name: "e7_tender_approvals", crop: MAIN, caps: ["Approvals tab", "Levels and approvers"] },
    { name: "e8_commercial", crop: MAIN, caps: ["Log a negotiation", "Submit the revision for approval", "Commercial tab"] },
    "A price revision R1 or R2 goes through its own approval. The previous revision is superseded when the new one is approved.");
  await dualStep("E5", "Mark Won creates the project, Mark Lost opens analysis",
    { name: "e11_mark_won", crop: MAIN, caps: ["Project start date", "Project manager", "Mark won and create project"] },
    { name: "e12_mark_lost", crop: MAIN, caps: ["Primary reason", "Mark lost and open analysis"] },
    "Mark Won asks for a final approval. When approved, the project appears with stages and budget lines.");
  await singleStep("E", "E6", "Loss analysis: learn from lost tenders", "e14_loss_detail", ["Primary reason", "Winner price", "Lessons learned", "Save analysis"],
    "Loss analysis closes through its own approval and feeds the loss register.");

  // ===================================================== F Projects
  divider("divF", ["F"], "F", "Projects", "Stages, route map, budget and progress.", "Golden order step 11", "A won tender becomes a project.");
  await singleStep("F", "F1", "Project overview: one page, one status", "f2_project_overview", ["Project and RAG status", "Stages tab", "Map tab", "Subcontracts tab"],
    "KPIs: progress, SPI, CPI, forecast finish and delay. Tabs run left to right in the order of work.");
  await singleStep("F", "F2", "Add a stage: chainage and quantities", "f4_stage_new", ["Stage name", "Planned quantity", "Chainage from / to", "Stage budget", "Create stage"],
    "Stages are the units you assign to subcontractors. You can also split a drawn route into equal stages.");
  await dualStep("F3", "Map: draw the route, split into stages",
    { name: "f7_map", crop: MAIN, caps: ["Edit map", "Open in Live Ops Map", "Route coloured by stage status"] },
    { name: "f8_map_edit", crop: MAIN, caps: ["Drawing toolbar", "Split route into N stages", "Or enter chainages"] },
    "Draw the route with the toolbar, press Save on the map, then split it into stages.");
  await dualStep("F4", "Budget, progress and verification",
    { name: "f9_budget", crop: MAIN, caps: ["Budget & Cost tab", "Add a manual cost"] },
    { name: "f10_progress", crop: MAIN, caps: ["Add a report", "Verify a portal report", "Reject with a reason"] },
    "Sub-projects, delays and issues and documents sit in their own tabs. Only verified reports count toward progress.");

  // ===================================================== G Suppliers
  divider("divG", ["G"], "G", "Subcontractors & suppliers", "Registration, approval and portal access.", "Golden order step 5 (and approved supplier)", "Two ways in: the supplier registers itself, or staff create the record.");
  {
    const s = newSlide("LIGHT", "Gpaths");
    s.addText("Two ways to get an approved supplier", { placeholder: "title" });
    // path 1
    card(s, 0.55, 1.25, 12.25, 2.55, { radius: 0.12 });
    chip(s, "Path 1 · The supplier registers itself", 0.8, 1.4, 4.2, 0.42, { fontSize: 14, bold: true, fill: C.accent1, color: C.background1 });
    chip(s, "/suppliers  →  Register", 5.2, 1.4, 2.4, 0.42, { fontSize: 13, bold: true, fill: TINT, color: C.accent1 });
    const wiz = ["Account", "Company", "Categories & regions", "Contacts & bank", "HSE & quality", "Experience", "Documents", "Review & declare"];
    wiz.forEach((w, i) => {
      const x = 0.85 + i * 1.5;
      if (i < 7) arrow(s, x + 0.55, 2.4, x + 1.0, 2.4, SLATE, 1.5);
      numCircle(s, i + 1, x + 0.1, 2.12, 0.44, { fontSize: 15, noShadow: true });
      T(s, w, { x: x - 0.35, y: 2.65, w: 1.45, h: 0.7, fontSize: 12.5, align: "center", color: C.text1, bold: true });
    });
    T(s, "8-step wizard. Each step saves, so the supplier can stop and continue later.", { x: 7.8, y: 1.45, w: 4.8, h: 0.35, fontSize: 12.5, color: SLATE, align: "right" });
    // path 2
    card(s, 0.55, 4.0, 12.25, 1.1, { radius: 0.12 });
    chip(s, "Path 2 · Staff create it", 0.8, 4.2, 3.2, 0.42, { fontSize: 14, bold: true, fill: C.accent1, color: C.background1 });
    chip(s, "/subcontractors/new", 4.2, 4.2, 2.6, 0.42, { fontSize: 13, bold: true, fill: TINT, color: C.accent1 });
    T(s, "Staff enter the profile and upload documents. The onboarding checklist then goes to approval.", { x: 7.1, y: 4.15, w: 5.5, h: 0.55, fontSize: 13, color: SLATE, valign: "middle" });
    // join
    const steps = ["Registrations queue", "Review: accept / query each item", "Refer back  ·  Approve  ·  Reject", "Approved supplier + portal access"];
    steps.forEach((t, i) => {
      const x = 0.7 + i * 3.1;
      if (i < 3) arrow(s, x + 2.75, 6.1, x + 3.15, 6.1, SLATE, 2);
      s.addText(t, { shape: pres.ShapeType.roundRect, rectRadius: 0.12, x, y: 5.6, w: 2.8, h: 1.0, align: "center", valign: "middle", margin: 0.08, fontSize: 14, bold: true, color: i === 3 ? C.background1 : C.text1, fill: { color: i === 3 ? C.accent2 : C.background1 }, line: { color: "D9DCE6", width: 0.75 }, shadow: shadow() });
    });
    s.addNotes("Path 1 is the normal route: the supplier registers on the public page, completes eight steps, and submits. Path 2 is for suppliers you already know. Both end in the same review queue and the same approval, and only an approved supplier can be assigned work or invited to bid.");
  }
  await dualStep("G1", "Supplier self-registration (public page)",
    { name: "g1_suppliers_landing", crop: { x: 0, y: 0, w: 1440, h: 864 }, caps: ["Register your company", "Sign in", "Pick the country"] },
    { name: "g2_supplier_register", crop: { x: 0, y: 0, w: 1440, h: 864 }, caps: ["Country of registration", "Company legal name", "Work e-mail = login"] },
    "Public forms are protected by a honeypot and a rate limit. The other seven steps run inside the supplier portal.");
  await singleStep("G", "G2", "Or staff create the supplier", "g6_subcontractor_new", ["Company name", "Trade licence number", "E-mail", "Create subcontractor"],
    "Use this for known suppliers. They can then be invited to the portal from the Portal access tab.");
  await singleStep("G", "G3", "Registrations queue", "g7_registrations_queue", ["New and submitted", "Referred back", "Open a registration"],
    "The queue shows SLA waiting days and the reviewer. Open a registration to review it.");
  await dualStep("G4", "Review each item, then decide",
    { name: "g8_registration_review", crop: MAIN, caps: ["Section to review", "Accept", "Query (comment required)", "Decision panel"] },
    { name: "g9_registration_decision", crop: MAIN, caps: ["Refer back with a note", "Approve: categories, grade, validity", "Reject with a reason"] },
    "Approval runs through the subcontractor onboarding workflow. The supplier gets an e-mail for every decision.");
  await dualStep("G5", "Supplier detail and portal access",
    { name: "g10_supplier_profile", crop: MAIN, caps: ["Profile", "Documents (with expiry)", "Onboarding checklist", "Portal access"] },
    { name: "g13_supplier_portal_access", crop: MAIN, caps: ["Portal address", "Add a portal user", "Open portal as the supplier"] },
    "Temporary passwords are shown once. The read-only admin view shows what the supplier sees.");
  await dualStep("G6", "Setup: categories and document types",
    { name: "g14_categories", crop: { x: 250, y: 60, w: 1190, h: 700 }, caps: ["Add a category"] },
    { name: "g15_doc_types", crop: { x: 250, y: 60, w: 1190, h: 700 }, caps: ["Add a document type"] },
    "Categories drive tender invitations. Document types drive the registration checklist and expiry alerts.");

  // ===================================================== H Assign
  divider("divH", ["H"], "H", "Assign work: two routes", "Give a stage to a subcontractor.", "Golden order step 12a / 12b", "Direct assignment is quick. A tender is competitive and audited.");
  {
    const s = newSlide("LIGHT", "Hdecide");
    s.addText("A stage needs a subcontractor: which route?", { placeholder: "title" });
    s.addText("Stage ready", { shape: pres.ShapeType.roundRect, rectRadius: 0.12, x: 5.17, y: 1.3, w: 3.0, h: 0.7, align: "center", valign: "middle", fontSize: 18, bold: true, color: C.background1, fill: { color: DARK }, line: { type: "none" } });
    arrow(s, 6.67, 2.0, 3.6, 2.7, SLATE, 2.25); arrow(s, 6.67, 2.0, 9.7, 2.7, SLATE, 2.25);
    const cols = [
      { x: 0.7, head: "Assign directly", fill: C.accent1, tag: "12a", pts: ["Known supplier, urgent or small", "One form, subcontract created", "Button on the Subcontracts tab"], tail: "Subcontract" },
      { x: 6.9, head: "Float a tender", fill: C.accent2, tag: "12b", pts: ["Compare prices, formal and audited", "Bids, evaluation and award", "Assignment is created automatically"], tail: "Subcontract (awarded via tender)" },
    ];
    cols.forEach((c) => {
      card(s, c.x, 2.7, 5.75, 3.9, { radius: 0.14 });
      s.addText(c.head, { shape: pres.ShapeType.roundRect, rectRadius: 0.1, x: c.x + 0.3, y: 2.95, w: 4.0, h: 0.6, align: "center", valign: "middle", fontSize: 19, bold: true, color: C.background1, fill: { color: c.fill }, line: { type: "none" } });
      s.addText(c.tag, { shape: pres.ShapeType.ellipse, x: c.x + 4.55, y: 2.96, w: 0.58, h: 0.58, align: "center", valign: "middle", margin: 0, fontSize: 14, bold: true, color: C.background1, fill: { color: C.accent1 }, line: { color: C.background1, width: 1.5 } });
      c.pts.forEach((p, k) => {
        numCircle(s, k + 1, c.x + 0.4, 3.9 + k * 0.62, 0.34, { fontSize: 13, noShadow: true });
        T(s, p, { x: c.x + 0.9, y: 3.88 + k * 0.62, w: 4.6, h: 0.42, fontSize: 16, color: C.text1, valign: "middle" });
      });
      chip(s, "Result:  " + c.tail, c.x + 0.4, 5.85, 4.95, 0.5, { fontSize: 14, bold: true, fill: TINT, color: C.accent1 });
    });
    s.addNotes("Both buttons sit on the project's Subcontracts tab. Choose direct assignment for speed. Choose a tender when you want competing, sealed bids and an approval trail. Either way you end up with a subcontract on that stage.");
  }
  await singleStep("H", "H1", "Both routes start on the Subcontracts tab", "h1_two_routes", ["Assign directly", "Float a tender", "Subcontracts tab"],
    "Stages that are already assigned or out to tender are disabled for a new tender.");
  await dualStep("H2", "Assign directly: fill the form, see the result",
    { name: "h2_direct_form", crop: MAIN, caps: ["Choose an approved subcontractor", "Choose the stage", "Contract value", "Retention %", "Create subcontract"] },
    { name: "h3_direct_result", crop: { x: 250, y: 330, w: 1190, h: 570 }, caps: ["New subcontract on the stage"] },
    "The new subcontract appears with the label Direct. The subcontractor portal is switched off until you enable it.");

  // ===================================================== I Procurement
  divider("divI", ["I"], "I", "Procurement: supplier tenders", "Float, bid, evaluate and award.", "Golden order step 12b", "Sealed bids: before opening nobody sees prices.");
  {
    const s = newSlide("LIGHT", "Ilife");
    s.addText("Supplier tender lifecycle", { placeholder: "title" });
    const r1 = [["Draft", "Staff prepare"], ["Approval", "rfx_publish"], ["Published", "Suppliers bid"], ["Closed", "Bids sealed"], ["Opening", "Bid register"]];
    const r2 = [["Evaluation", "Gates and scores"], ["Recommended", "Comparison sheet"], ["Award approval", "rfx_award"], ["Awarded", "Letter of Award"]];
    chain(s, r1.map((a) => ({ label: a[0], sub: a[1] })), 0.55, 1.35, 12.25, { d: 0.62 });
    chain(s, r2.map((a, i) => ({ label: a[0], sub: a[1], fill: i === 3 ? C.accent2 : undefined })), 0.55, 3.85, 9.8, { d: 0.62, start: 5 });
    chip(s, "Assignment created automatically:  Awarded via tender", 2.2, 6.15, 6.6, 0.55, { fontSize: 15, bold: true, fill: "DDF3E4", color: GREEN });
    s.addNotes("Nine statuses. A draft goes for publication approval, then suppliers bid until the closing time. Closing is automatic or you can close bidding early. Opening shows the bid register. Evaluation applies gates and scores, the recommendation goes for award approval, and the award creates the subcontract on the stage.");
  }
  await dualStep("I1", "Templates, then a new supplier tender",
    { name: "i2_templates", crop: { x: 250, y: 150, w: 1190, h: 500 }, caps: ["Open a template", "Duplicate to adapt"] },
    { name: "i4_new_tender", crop: MAIN, caps: ["Project", "Stages to tender", "Title", "Template", "Create draft"] },
    "Templates hold the evaluation steps, scoring criteria and mandatory requirements. A draft is created from the stage budget lines.");
  await dualStep("I2", "Dates, BOQ and the tender board",
    { name: "i6_edit_dates", crop: MAIN, caps: ["Closing date and time", "Opening date and time", "Save dates"] },
    { name: "i8_edit_committee", crop: MAIN, caps: ["Add committee members"] },
    "The editor has eight cards: details, dates, terms, BOQ, steps and requirements, board, invitees and documents.");
  await dualStep("I3", "Submit for approval",
    { name: "i9_submit_approval", crop: MAIN, caps: ["Submit for approval"] },
    { name: "i10_after_submit", crop: MAIN, caps: ["Approvals tab shows the request"] },
    "Publication needs approval. After approval the tender is published or scheduled, and invited suppliers get an e-mail.");
  await dualStep("I4", "Supplier side: find the tender and bid",
    { name: "j14_tenders_opps", crop: { x: 250, y: 60, w: 1190, h: 520 }, caps: ["Opportunities", "My bids", "Awarded"] },
    { name: "j17_bid_step1", crop: MAIN, caps: ["Step 1: technical envelope", "Step 2: priced BOQ", "Step 3: review and submit"] },
    "Suppliers see only their own bid. The bid workspace has three steps and ends with a receipt hash.");
  await dualStep("I5", "Bid workspace: prices, then submit",
    { name: "j18_bid_step2", crop: MAIN, caps: ["Priced BOQ with live totals"] },
    { name: "j19_bid_step3", crop: MAIN, caps: ["Review and submit"] },
    "The checklist shows what is still missing before the bid can be submitted.");
  await dualStep("I6", "Opening and evaluation",
    { name: "i14_opening", crop: MAIN, caps: ["Opening tab: bid register and receipt hashes"] },
    { name: "i15_evaluation", crop: MAIN, caps: ["Evaluation tab", "Compliant", "Non-compliant"] },
    "Only board members who declared no conflict of interest can score. Two-envelope tenders unseal prices only after the technical evaluation.");
  await singleStep("I", "I7", "Comparison sheet: ranking and prices", "i16_comparison", ["Ranking and price sheet by bidder"],
    "The person who recommended the winner cannot approve the award.", { crop: { x: 250, y: 150, w: 1190, h: 640 } });
  await singleStep("I", "I7b", "Recommendation and award", "i17_recommendation", ["Recommendation, justification and committee sign-off"],
    "The recommendation goes to award approval.", { crop: { x: 250, y: 150, w: 1190, h: 640 } });
  await singleStep("I", "I8", "Award approval levels", "i18_award_approval", ["Award approval levels"],
    "Publication and award each have their own approval.", { crop: { x: 250, y: 500, w: 1190, h: 400 } });
  await singleStep("I", "I8b", "The assignment is created automatically", "i20_assignment_via_tender", ["Subcontract created: Awarded via tender"],
    "On final approval the subcontract is created automatically and the supplier receives the Letter of Award.", { crop: { x: 250, y: 60, w: 1190, h: 714 } });

  // ===================================================== J Supplier portal
  divider("divJ", ["J"], "J", "Subcontractor portal", "The supplier's own view.", "Golden order step 13", "Sign in at /p/gulf-trench with the demo supplier login.");
  await singleStep("J", "J1", "Supplier dashboard", "j1_supplier_dashboard", ["Projects", "Tenders (badge = open opportunities)", "Invoices"],
    "Everything is scoped to this company. Another company's data returns a 404.");
  await dualStep("J2", "Post progress, then invoice",
    { name: "j5_progress_new", crop: MAIN, caps: ["Report date", "Quantity done", "Work done and photos", "Add crew"] },
    { name: "j9_invoice_lines", crop: MAIN, caps: ["Fill to contract", "Quantity this period", "Submit invoice"] },
    "Progress waits for staff verification. Invoices need a tax invoice file. VAT is added automatically.");
  await dualStep("J3", "Track the invoice and request a certificate",
    { name: "j10_invoice_detail", crop: MAIN, caps: ["Invoice and its status chain"] },
    { name: "j11_certificates", crop: MAIN, caps: ["Request certificate", "Issued certificates"] },
    "The invoice status chain shows where the money is: submitted, reviewed, certified, approved, paid.");
  await dualStep("J4", "Issues, payments and statement",
    { name: "j12_issues", crop: MAIN, caps: ["Raise issue / RFI"] },
    { name: "j13_payments", crop: MAIN, caps: ["Export CSV", "Filter by subcontract"] },
    "The Team page lets the owner invite and disable portal users.");

  // ===================================================== K Invoices
  divider("divK", ["K", "L"], "K", "Progress → Invoice → Payment", "Verify, certify, approve, pay. Then completion certificates.", "Golden order steps 14, 15 and 16", "Staff side. Includes section L, completion certificates.");
  {
    const s = newSlide("LIGHT", "Kchain");
    s.addText("An invoice moves through these statuses", { placeholder: "title" });
    chain(s, [
      { label: "Submitted", sub: "Supplier or staff" }, { label: "Under review", sub: "Start review" },
      { label: "Certified", sub: "Amount certified" }, { label: "Approved", sub: "Approval workflow" },
      { label: "Paid", sub: "Mark paid", fill: C.accent2 },
    ], 0.55, 2.1, 12.25, { d: 0.78, labelSize: 18, subSize: 14 });
    chip(s, "Rejected at any step → back to the supplier with a reason", 2.6, 5.15, 8.1, 0.55, { fontSize: 15, bold: true, fill: "FBE0E0", color: RED });
    chip(s, "Every amount also shows its USD equivalent at the locked rate", 2.6, 5.95, 8.1, 0.55, { fontSize: 15, bold: true, fill: TINT, color: C.accent1 });
    s.addNotes("Certify means the project team agrees the measured quantity. Approve runs the invoice approval workflow, and payment has its own approval. The USD line on each invoice uses the rate locked on the invoice date.");
  }
  await dualStep("K1", "Verify progress, then work the invoice queue",
    { name: "k1_verify_progress", crop: MAIN, caps: ["Verify the report", "Reject with a reason"] },
    { name: "k2_invoice_queue", crop: MAIN, caps: ["Submitted", "Certified", "Paid"] },
    "Only verified reports count toward progress. The invoice queue is cross-project.");
  await singleStep("K", "K2", "Certify the invoice", "k3_invoice_detail_submitted", ["Start review", "Certify", "Reject", "Download PDF"],
    "Certification reduces quantities to what was measured and records remarks per line. Start review first, then Certify.", { crop: { x: 250, y: 60, w: 1190, h: 714 } });
  await singleStep("K", "K2b", "Every invoice shows its USD equivalent", "k4_invoice_usd", ["USD equivalent at the locked rate"],
    "The USD line uses the exchange rate locked on the invoice date, so reports stay stable when rates change.", { crop: { x: 250, y: 150, w: 1190, h: 714 } });
  await dualStep("K3", "Approve, then mark paid",
    { name: "k6_invoice_approval_panel", crop: MAIN, caps: ["Approve", "Payment approval status"] },
    { name: "k7_mark_paid", crop: MAIN, caps: ["Mark paid"] },
    "Payment runs through the invoice payment approval. Mark paid records the amount and date.");
  {
    const s = newSlide("LIGHT", "Kpdf");
    s.addText("Invoice PDF: print or send to the supplier", { placeholder: "title" });
    const iw = 1075, ih = 1500;
    const bw = 4.2, bh = 5.5;
    const sc = bh / ih;
    const w = iw * sc, x = 0.9;
    s.addShape(pres.ShapeType.roundRect, { x: x - 0.07, y: 1.3 - 0.07, w: w + 0.14, h: bh + 0.14, rectRadius: 0.06, fill: { color: C.background1 }, line: { color: "D9DCE6", width: 0.75 }, shadow: shadow() });
    const pdfImg = path.join(IMG_CACHE, "invoice_pdf.jpg");
    await sharp(path.join(SHOTS, "invoice-15-pdf.png")).extract({ left: 0, top: 0, width: 1075, height: 1500 }).jpeg({ quality: 86 }).toFile(pdfImg);
    s.addImage({ path: pdfImg, x, y: 1.3, w, h: bh, altText: "Invoice PDF page" });
    const marks = [[60, 195, 465, 180, "l"], [60, 580, 950, 70, "r"], [880, 678, 132, 64, "r"], [578, 1023, 420, 38, "r"]];
    marks.forEach((m, i) => {
      s.addShape(pres.ShapeType.roundRect, { x: x + m[0] * sc - 0.02, y: 1.3 + m[1] * sc - 0.02, w: m[2] * sc + 0.04, h: m[3] * sc + 0.04, rectRadius: 0.04, fill: { type: "none" }, line: { color: C.accent1, width: 1.75 } });
      const cx = m[4] === "l" ? x + m[0] * sc : x + (m[0] + m[2]) * sc, cy = 1.3 + m[1] * sc;
      numCircle(s, i + 1, Math.min(cx, x + w - 0.2) - 0.15, cy - 0.15, 0.3, { fontSize: 12 });
    });
    const caps = ["Supplier and bill-to details", "Invoice lines", "PAID stamp once paid", "Net payable after retention and advance"];
    caps.forEach((c, i) => { numCircle(s, i + 1, 6.1, 1.5 + i * 0.95, 0.38, { fontSize: 14 }); T(s, c, { x: 6.65, y: 1.48 + i * 0.95, w: 6, h: 0.6, fontSize: 18, color: C.text1 }); });
    chip(s, "Download PDF button is on every invoice", 6.1, 5.5, 6.2, 0.55, { fontSize: 15, bold: true, fill: TINT, color: C.accent1 });
    s.addNotes("The PDF is generated on the server. It carries a DRAFT mark until the invoice is certified and a PAID stamp afterwards, plus the approval trail.");
  }
  await dualStep("L1", "Completion certificates (staff)",
    { name: "l1_certificates_staff", crop: MAIN, caps: ["New certificate", "Issue a requested certificate"] },
    { name: "l2_certificate_new", crop: MAIN, caps: ["Certificate type", "Percent complete", "Save certificate"] },
    "Suppliers can request a certificate from their portal. Staff issue or reject it, with approval if configured.");

  // ===================================================== M Client portal
  divider("divM", ["M"], "M", "Client portal", "The customer's read-only view.", "Golden order step 17", "Sign in at /c/rta with the demo client login.");
  await singleStep("M", "M1", "Client dashboard", "m1_client_dashboard", ["Projects", "Live map"],
    "Costs, CPI, subcontract values and unverified reports never reach the client.");
  await dualStep("M2", "Projects, schedule and the live map",
    { name: "m2_client_projects", crop: MAIN, caps: ["Cards or table view", "Open a project"] },
    { name: "m3_client_project", crop: MAIN, caps: ["Project map", "Reports"] },
    "Each project has Overview, Map, Schedule, Progress, Photos, Issues and Reports tabs.");
  await dualStep("M3", "Map time machine, photos and reports",
    { name: "m4_client_map", crop: MAIN, caps: ["Colour by delay cause", "Play the time slider"] },
    { name: "m6_client_reports", crop: MAIN, caps: ["Monthly progress summary", "Project progress report"] },
    "Reports are printable and can be exported as CSV. Photos come only from verified progress reports.");

  // ===================================================== N Dashboard
  divider("divN", ["N", "O"], "N", "Dashboard, Live Ops Map & search", "Where the owner starts the day. Plus the e-mail outbox.", "Golden order steps 18 and 19", "Includes section O, the e-mail outbox.");
  await dualStep("N1", "Dashboard and Live Ops Map",
    { name: "n1_dashboard", crop: MAIN, caps: ["Executive dashboard", "Approvals waiting"] },
    { name: "n3_live_ops_map", crop: MAIN, caps: ["Colour by delay cause", "Plan vs actual", "Time slider and replay"] },
    "Switch country with the top bar and every number changes. Global search finds tenders, projects and subcontractors.");
  await dualStep("N2", "Search and the e-mail outbox",
    { name: "n5_search", crop: MAIN, caps: ["Global search"] },
    { name: "o1_email_outbox", crop: MAIN, caps: ["Filter by template", "Filter by status"] },
    "Every mail the system sends is recorded in the outbox: invitations, receipts, Letter of Award and regrets. Demo mode only logs them.");

  // ===================================================== Demo script
  section("Demo script");
  const ref = (k) => (reg[k] ? "p." + reg[k] : "");
  const phases = [
    { key: "demo1", title: "Demo phase 1 · Set the stage", mins: "3 min", rows: [
      ["Switch country", "Top bar flag → Oman → back to UAE", "A2"],
      ["Create client", "Clients → New client → Save", "D1"],
    ], login: "Admin: admin@alnoor.demo" },
    { key: "demo2", title: "Demo phase 2 · Sell", mins: "6 min", rows: [
      ["Create tender and budget", "Tenders → New tender → Budget / BOQ tab", "E1"],
      ["Approve", "Send for review → approvers decide in the inbox", "C2"],
      ["Mark won → project", "Overview → Mark Won → project appears", "E5"],
    ], login: "Admin, then hamdan.al.zaabi@alnoor.demo (Password@123)" },
    { key: "demo3", title: "Demo phase 3 · Deliver", mins: "8 min", rows: [
      ["Add stages", "Project → Stages tab → Add stage", "F2"],
      ["Float a supplier tender", "Subcontracts tab → Float a tender → Create draft", "I1"],
      ["Supplier bids (portal)", "/p/gulf-trench → Tenders → Start bid", "I4"],
      ["Evaluate and award", "Evaluation → Comparison → Recommendation → Award", "I6"],
    ], login: "rashid.al.mazrouei@alnoor.demo · bilal.siddiqui@gulftrenchcabl-demo.ae" },
    { key: "demo4", title: "Demo phase 4 · Get paid and report", mins: "6 min", rows: [
      ["Supplier posts progress and invoice", "Portal → Progress updates → New → Invoices → New", "J2"],
      ["Certify and pay", "Invoices → Certify → Approve → Mark paid", "K2"],
      ["Client portal view", "/c/rta → Projects → Live map", "M2"],
      ["Dashboard", "Executive dashboard → Live Ops Map", "N1"],
    ], login: "imran.qureshi@alnoor.demo · khalid.mansoori@rta-demo.ae" },
  ];
  let stepNo = 0;
  phases.forEach((p) => {
    const s = newSlide("LIGHT", p.key);
    s.addText(p.title, { placeholder: "title" });
    chip(s, p.mins, 11.4, 0.45, 1.4, 0.4, { fontSize: 14, bold: true, fill: TINT, color: C.accent1 });
    p.rows.forEach((r, i) => {
      const y = 1.45 + i * 1.22;
      stepNo += 1;
      card(s, 0.55, y, 12.25, 1.0, { radius: 0.12 });
      numCircle(s, stepNo, 0.8, y + 0.2, 0.6, { fontSize: 20 });
      T(s, r[0], { x: 1.7, y: y + 0.1, w: 4.3, h: 0.8, fontSize: 20, bold: true, color: C.text1, valign: "middle" });
      arrow(s, 6.05, y + 0.5, 6.55, y + 0.5, SLATE, 2);
      T(s, r[1], { x: 6.7, y: y + 0.1, w: 4.6, h: 0.8, fontSize: 15, color: C.text1, valign: "middle" });
      chip(s, ref(r[2]), 11.55, y + 0.28, 1.05, 0.44, { fontSize: 14, bold: true, fill: TINT, color: C.accent1 });
    });
    T(s, "Login: " + p.login, { x: 0.55, y: 6.55, w: 12.2, h: 0.35, fontSize: 13, color: SLATE });
    s.addNotes("Click this, then that. The page badge on the right points to the module slide that shows the screen. " + p.title + ".");
  });

  // ===================================================== Cheat sheet
  section("Cheat-sheet");
  {
    const s = newSlide("LIGHT", "cheat");
    s.addText("Cheat-sheet: the golden order, logins and URLs", { placeholder: "title" });
    const order = ["Company, countries, FX", "Departments", "Users & roles", "Approval workflows", "Supplier categories & docs", "Client", "Tender", "Budget / BOQ", "Approve & submit", "Won → Project", "Stages, map", "Assign OR float tender", "Supplier posts progress", "Verify progress", "Invoice → certify → approve → pay", "Completion certificate", "Client portal", "Dashboard & map", "Approvals inbox"];
    order.forEach((t, i) => {
      const col = i < 10 ? 0 : 1, row = i < 10 ? i : i - 10;
      const x = 0.55 + col * 3.55, y = 1.3 + row * 0.56;
      const lab = String(i + 1);
      s.addText(lab, { shape: pres.ShapeType.ellipse, x, y, w: 0.4, h: 0.4, align: "center", valign: "middle", margin: 0, fontSize: 12, bold: true, color: C.background1, fill: { color: C.accent1 }, line: { color: C.background1, width: 1.25 } });
      T(s, t, { x: x + 0.5, y: y - 0.02, w: 2.95, h: 0.44, fontSize: 13, bold: true, color: C.text1, valign: "middle" });
    });
    // logins table
    const rows = [
      ["Admin (UAE + Oman)", "/login", "admin@alnoor.demo", "Admin@12345"],
      ["Other staff", "/login", "first.last@alnoor.demo", "Password@123"],
      ["Procurement UAE", "/login", "rashid.al.mazrouei@alnoor.demo", "Password@123"],
      ["Supplier UAE", "/p/gulf-trench", "bilal.siddiqui@gulftrenchcabl-demo.ae", "Portal@123"],
      ["Supplier Oman", "/p/al-hajar", "said.busaidi@alhajar-demo.om", "Portal@123"],
      ["Client", "/c/rta", "khalid.mansoori@rta-demo.ae", "Portal@123"],
    ];
    const hdr = (t) => ({ text: t, options: { bold: true, color: "FFFFFF", fill: { color: DARK }, fontSize: 12, valign: "middle" } });
    const body = rows.map((r, i) => r.map((c, k) => ({ text: c, options: { fontSize: 11.5, color: "111827", bold: k === 0, fill: { color: i % 2 ? "F3F4FA" : "FFFFFF" }, valign: "middle" } })));
    s.addTable([[hdr("Who"), hdr("Where"), hdr("Login"), hdr("Password")], ...body], { x: 7.55, y: 1.3, w: 5.3, colW: [1.05, 0.9, 1.9, 1.45], rowH: 0.52, border: { type: "solid", color: "E5E7EB", pt: 0.75 }, margin: [0.03, 0.06, 0.03, 0.06], objectName: "Logins table" });
    chip(s, "Staff app  /login      Supplier portal  /p/<slug> · /suppliers      Client portal  /c/<slug>", 7.75, 5.4, 5.05, 0.75, { fontSize: 12, bold: true, fill: TINT, color: C.accent1 });
    T(s, "Demo data only. Never use these logins in production.", { x: 7.75, y: 6.35, w: 5.05, h: 0.3, fontSize: 11.5, color: SLATE });
    s.addNotes("One page to keep next to the keyboard. If in doubt, go back to number 1 and move down the list.");
  }

  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("wrote", OUT, "slides:", slideNo);
  console.log(JSON.stringify(reg));
}
main().catch((e) => { console.error(e); process.exit(1); });

// The page: read input, grow the graph, draw the tree.
import { buildGraph, summarize } from "./lib/graph.js";
import { layoutTree, TREE, rng } from "./lib/layout.js";
import { isNpmName, packageUrl, parseManifest, parseRepoInput } from "./lib/manifest.js";
import { loadNpmPackage, loadRepo, npmDeps } from "./lib/sources.js";

const $ = (s) => document.querySelector(s);
const svg = $("#tree");
const NS = "http://www.w3.org/2000/svg";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const COLORS = { 1: "#e0483f", 2: "#f0b429", 3: "#4ea3f1", dev: "#b48cf2" };
let current = null; // { label, graph, ecosystem, query }
let run = 0;

const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
};

function status(text, isError = false) {
  const s = $("#status");
  s.textContent = text;
  s.classList.toggle("error", isError);
}

// ---- Drawing

function drawScene(label) {
  svg.replaceChildren();
  el("title", { id: "tree-title" }, svg).textContent = `Dependency tree for ${label}`;
  const defs = el("defs", {}, svg);
  const needles = el("linearGradient", { id: "needles", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  el("stop", { offset: 0, "stop-color": "#2f9a62" }, needles);
  el("stop", { offset: 1, "stop-color": "#165b39" }, needles);
  const shine = el("radialGradient", { id: "shine", cx: 0.35, cy: 0.32, r: 0.75 }, defs);
  el("stop", { offset: 0, "stop-color": "#fff", "stop-opacity": 0.85 }, shine);
  el("stop", { offset: 0.28, "stop-color": "#fff", "stop-opacity": 0.12 }, shine);
  el("stop", { offset: 1, "stop-color": "#000", "stop-opacity": 0.28 }, shine);
  const glow = el("filter", { id: "glow", x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
  el("feGaussianBlur", { stdDeviation: 6 }, glow);

  // Ground, trunk and three tiers of branches.
  el("ellipse", { cx: 400, cy: 842, rx: 300, ry: 26, fill: "#e9eef8", opacity: 0.9 }, svg);
  el("rect", { x: 372, y: 760, width: 56, height: 84, rx: 6, fill: "#6b4226" }, svg);
  const { cx, apexY, baseY, halfBase, tiers } = TREE;
  for (const [top, bottom, half] of tiers) {
    const wob = Array.from({ length: 7 }, (_, i) => {
      const x = cx - half + (i * (2 * half)) / 6;
      return `${x},${bottom - (i % 2 ? 0 : 10)}`;
    }).join(" ");
    el("polygon", { points: `${cx},${top} ${wob}`, fill: "url(#needles)", stroke: "#0f4a2d", "stroke-width": 2, "stroke-linejoin": "round" }, svg);
  }

  // A string of lights spiralling down.
  const lights = el("g", { "aria-hidden": "true" }, svg);
  const rand = rng(label);
  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const y = apexY + 50 + t * (baseY - apexY - 70);
    const w = ((y - apexY) / (baseY - apexY)) * halfBase - 10;
    const x = cx + Math.sin(t * Math.PI * 7) * w;
    const b = el("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 2.6, fill: ["#fff3b0", "#ffd1dc", "#c8f7ff"][i % 3], class: "bulb" }, lights);
    b.style.animationDelay = `${(rand() * 2.6).toFixed(2)}s`;
  }

  // Star and the project's name.
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 ? 15 : 36;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(apexY - 22 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  el("polygon", { points: star, fill: "#f5c542", filter: "url(#glow)", opacity: 0.7 }, svg);
  el("polygon", { points: star, fill: "#f5c542", stroke: "#fff3b0", "stroke-width": 1.5 }, svg);
  const name = el("text", { x: cx, y: apexY - 74, "text-anchor": "middle", fill: "#eef2fb", "font-size": 26, "font-weight": 700, "font-family": "system-ui, sans-serif" }, svg);
  name.textContent = label.length > 34 ? `${label.slice(0, 33)}…` : label;
}

function drawOrnaments(graph, ecosystem, seed) {
  const byName = new Map(graph.nodes.map((n) => [n.name, n]));
  const { placed, hidden } = layoutTree(graph.nodes, seed);
  const pos = new Map(placed.map((p) => [p.name, p]));

  const garlands = el("g", {}, svg);
  const lines = [];
  for (const n of graph.nodes) {
    const a = pos.get(n.name);
    if (!a) continue;
    for (const d of n.deps) {
      const b = pos.get(d);
      if (!b) continue;
      const mx = (a.x + b.x) / 2;
      const my = Math.max(a.y, b.y) + 18;
      lines.push({ from: n.name, to: d, e: el("path", { d: `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`, class: "garland" }, garlands) });
    }
  }

  const layer = el("g", { class: reduceMotion ? "" : "grow" }, svg);
  placed
    .slice()
    .sort((a, b) => a.y - b.y)
    .forEach((p, i) => {
      const n = byName.get(p.name);
      const fill = n.dev ? COLORS.dev : COLORS[Math.min(3, n.depth)];
      const g = el("g", { class: "ornament", tabindex: 0, role: "link", "aria-label": `${n.name}, ${n.dependents.length} dependents` }, layer);
      g.style.animationDelay = `${Math.min(1.6, i * 0.012).toFixed(3)}s`;
      el("line", { x1: p.x, y1: p.y - p.r - 6, x2: p.x, y2: p.y - p.r, stroke: "#d8c48a", "stroke-width": 1 }, g);
      el("rect", { x: p.x - p.r * 0.28, y: p.y - p.r - 3, width: p.r * 0.56, height: 5, rx: 1.5, fill: "#cfd6e6" }, g);
      el("circle", { cx: p.x, cy: p.y, r: p.r, fill, stroke: "#0b1530", "stroke-width": 2 }, g);
      el("circle", { cx: p.x, cy: p.y, r: p.r, fill: "url(#shine)" }, g);
      if (p.r >= 21) {
        const t = el("text", { x: p.x, y: p.y + 4, "text-anchor": "middle", "font-size": Math.min(12, p.r * 0.5), fill: "#0b1530", "font-weight": 700, "font-family": "system-ui, sans-serif", "pointer-events": "none" }, g);
        const short = n.name.replace(/^@[^/]+\//, "");
        const fit = Math.floor((p.r * 2 - 6) / (Math.min(12, p.r * 0.5) * 0.6));
        t.textContent = short.length > fit ? `${short.slice(0, fit - 1)}…` : short;
      }

      const focus = (on) => {
        svg.classList.toggle("focused", on);
        const related = new Set([n.name, ...n.deps, ...n.dependents]);
        layer.querySelectorAll(".ornament").forEach((o) => o.classList.toggle("lit", on && related.has(o.dataset.name)));
        for (const l of lines) l.e.classList.toggle("lit", on && (l.from === n.name || l.to === n.name));
        showTip(on ? { n, p } : null);
      };
      g.dataset.name = n.name;
      g.addEventListener("mouseenter", () => focus(true));
      g.addEventListener("mouseleave", () => focus(false));
      g.addEventListener("focus", () => focus(true));
      g.addEventListener("blur", () => focus(false));
      const open = () => {
        const url = packageUrl(ecosystem, n.name);
        if (url) window.open(url, "_blank", "noopener");
      };
      g.addEventListener("click", open);
      g.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open()));
    });
  return hidden;
}

function showTip(info) {
  const tip = $("#tip");
  if (!info) return (tip.hidden = true);
  const { n, p } = info;
  const by = n.dependents.filter((d) => d !== current?.graph.root);
  const level = n.depth === 1 ? "Direct dependency" : `Pulled in by ${by.slice(0, 2).join(", ")}${by.length > 2 ? ` and ${by.length - 2} more` : ""}`;
  tip.replaceChildren();
  const b = document.createElement("b");
  b.textContent = n.name;
  const s = document.createElement("span");
  s.textContent = `${level}${n.dev ? " (dev)" : ""}. ${n.dependents.length} ${n.dependents.length === 1 ? "package depends" : "packages depend"} on it.`;
  tip.append(b, s);
  tip.hidden = false;
  const box = svg.getBoundingClientRect();
  const k = box.width / 800;
  tip.style.left = `${Math.min(box.width - 270, Math.max(0, p.x * k + 16))}px`;
  tip.style.top = `${Math.max(0, p.y * k - 20)}px`;
}

function fillTable(graph) {
  const rows = $("#rows");
  rows.replaceChildren();
  for (const n of [...graph.nodes].sort((a, b) => b.dependents.length - a.dependents.length || a.name.localeCompare(b.name))) {
    const tr = document.createElement("tr");
    for (const v of [n.name + (n.dev ? " (dev)" : ""), n.depth, n.dependents.length]) {
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(td);
    }
    rows.append(tr);
  }
}

function caption(graph, hidden) {
  const s = summarize(graph);
  const c = $("#caption");
  c.replaceChildren();
  if (!s.count) return (c.textContent = "No dependencies at all. A very minimalist tree. 🌲");
  const strong = (t) => Object.assign(document.createElement("strong"), { textContent: t });
  c.append(strong(`${s.count} ornaments`), ` · ${s.direct} direct · ${s.depth} ${s.depth === 1 ? "level" : "levels"} deep`);
  if (s.mostShared) c.append(" · most shared: ", strong(s.mostShared.name), ` (${s.mostShared.by} packages)`);
  if (graph.truncated || hidden.length) c.append(" · the biggest trees are trimmed to fit");
  if (graph.failed.length) c.append(` · ${graph.failed.length} ${graph.failed.length === 1 ? "package" : "packages"} couldn't be looked up just now`);
}

// ---- Loading

async function grow(source, query) {
  const mine = ++run;
  $("#caption").textContent = "";
  status("Finding the manifest…");
  try {
    const root = await source();
    if (mine !== run) return;
    drawScene(root.name);
    status("Growing… 0 packages");
    const graph = await buildGraph(root, {
      includeDev: $("#dev").checked,
      fetchDeps: root.ecosystem === "npm" ? (n) => npmDeps(n) : undefined,
      maxDepth: 3,
      maxNodes: 160,
      onProgress: (done) => mine === run && status(`Growing… ${done} packages checked`),
    });
    if (mine !== run) return;
    status("");
    current = { label: root.name, graph, ecosystem: root.ecosystem, query };
    const hidden = drawOrnaments(graph, root.ecosystem, root.name);
    caption(graph, hidden);
    fillTable(graph);
    if (query) history.replaceState(null, "", `?${new URLSearchParams({ q: query, ...($("#dev").checked ? { dev: 1 } : {}) })}`);
  } catch (e) {
    if (mine === run) status(e.message || "Something went wrong.", true);
  }
}

function growFromQuery(q) {
  const text = q.trim();
  if (!text) return;
  $("#q").value = text;
  const repo = parseRepoInput(text);
  if (repo) return grow(() => loadRepo(repo), text);
  if (isNpmName(text.toLowerCase())) return grow(() => loadNpmPackage(text.toLowerCase()), text);
  status("That doesn't look like a GitHub repo or an npm package name.", true);
}

$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  growFromQuery($("#q").value);
});
document.querySelectorAll(".samples button").forEach((b) => b.addEventListener("click", () => growFromQuery(b.dataset.q)));
$("#dev").addEventListener("change", () => current?.query && growFromQuery(current.query));

// Drop a manifest file anywhere.
let depth = 0;
addEventListener("dragenter", (e) => (e.preventDefault(), depth++, document.body.classList.add("dragging")));
addEventListener("dragleave", () => --depth <= 0 && ((depth = 0), document.body.classList.remove("dragging")));
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => {
  e.preventDefault();
  depth = 0;
  document.body.classList.remove("dragging");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  if (file.size > 2_000_000) return status("That file is too big to be a manifest.", true);
  const text = await file.text();
  history.replaceState(null, "", location.pathname);
  grow(async () => parseManifest(file.name, text), null);
});

// ---- Sharing

$("#link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("#link").textContent = "Link copied";
  } catch {
    $("#link").textContent = "Copy failed";
  }
  setTimeout(() => ($("#link").textContent = "Copy link"), 1800);
});

$("#png").addEventListener("click", () => {
  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", NS);
  clone.setAttribute("width", 1600);
  clone.setAttribute("height", 1800);
  clone.querySelectorAll(".garland").forEach((g) => g.remove());
  clone.querySelectorAll(".ornament, .bulb").forEach((o) => o.removeAttribute("class"));
  const bg = document.createElementNS(NS, "rect");
  Object.entries({ x: 0, y: 0, width: 800, height: 900, fill: "#0b1630" }).forEach(([k, v]) => bg.setAttribute(k, v));
  clone.insertBefore(bg, clone.firstChild);
  const credit = document.createElementNS(NS, "text");
  Object.entries({ x: 790, y: 890, "text-anchor": "end", fill: "#9fb0d4", "font-size": 14, "font-family": "system-ui, sans-serif" }).forEach(([k, v]) => credit.setAttribute(k, v));
  credit.textContent = "tree.joshmarsh.io";
  clone.append(credit);
  const img = new Image();
  img.onload = () => {
    const c = Object.assign(document.createElement("canvas"), { width: 1600, height: 1800 });
    c.getContext("2d").drawImage(img, 0, 0);
    c.toBlob((blob) => {
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${(current?.label || "tree").replace(/[^\w.-]+/g, "-")}-tree.png` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
});

// ---- Snow

(function snow() {
  const c = $("#snow");
  const ctx = c.getContext("2d");
  let flakes = [];
  const size = () => {
    c.width = innerWidth * devicePixelRatio;
    c.height = innerHeight * devicePixelRatio;
    flakes = Array.from({ length: Math.round(innerWidth / 9) }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, r: (Math.random() * 1.8 + 0.6) * devicePixelRatio, s: Math.random() * 0.6 + 0.3, w: Math.random() * 6.28 }));
  };
  size();
  addEventListener("resize", size);
  const tick = () => {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    for (const f of flakes) {
      f.y += f.s * devicePixelRatio;
      f.w += 0.01;
      f.x += Math.sin(f.w) * 0.3;
      if (f.y > c.height) (f.y = -4), (f.x = Math.random() * c.width);
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.283);
      ctx.fill();
    }
    if (!reduceMotion) requestAnimationFrame(tick);
  };
  tick();
})();

// ---- Start

const params = new URLSearchParams(location.search);
$("#dev").checked = params.get("dev") === "1";
growFromQuery(params.get("q") || "expressjs/express");

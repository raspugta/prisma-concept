// Prisma Diagnostics concept site, by Martizo Media: scroll state, UI and loader
import Lenis from "lenis";
import { createWorld, SPECTRUM, STAGES } from "./world.js";

const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const root = document.documentElement, body = document.body;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
root.classList.add("js");

/* ---------- smooth scroll + anchors ---------- */
const lenis = reduced ? null : new Lenis({ lerp: 0.11 });
window.__lenis = lenis;
const goTo = (y) => (lenis ? lenis.scrollTo(y, { duration: 1.6 }) : scrollTo(0, y));
const topOf = (el) => el.getBoundingClientRect().top + scrollY;
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"], dust-button[href^="#"]'); if (!a) return;
  const el = $(a.getAttribute("href")); if (!el) return;
  e.preventDefault(); e.stopImmediatePropagation(); setMenu(false); goTo(el.id === "top" ? 0 : topOf(el) + 2);
}, true);

const nav = $(".nav"), menu = $(".menu");
const setMenu = (o) => { nav.classList.toggle("open", o); menu.setAttribute("aria-expanded", o); };
menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

/* ---------- colour ---------- */
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lerpHex = (a, b, t) => { const x = rgb(a), y = rgb(b); return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join(""); };
const along = (list, f) => { const i = Math.min(list.length - 1, Math.max(0, Math.floor(f))); return lerpHex(list[i], list[Math.min(i + 1, list.length - 1)], f - i); };
const clamp = (x) => Math.min(1, Math.max(0, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const TEAL = "#1fb6ad", INK = "#04211f", ROOM = "#050808";

/* ---------- scroll state ---------- */
const act = Object.fromEntries($$("[data-act]").map((e) => [e.dataset.act, e]));
const visit = $(".visit"), doctors = $(".doctors"), lightCopy = $(".light-copy");
const sPanels = $$(".services .panel"), jPanels = $$(".journey .panel"), tabs = $$(".tabs button");
const weekEl = $(".week b"), needle = $(".ruler i");
// hold each item still for most of its share of the scroll, then hand over
const hold = (p, n) => { const x = Math.min(p * n, n - 0.001), i = Math.floor(x); return i === n - 1 ? i : i + ss(0.68, 1, x - i); };
const setPanels = (list, eff) => { const k = Math.round(eff); list.forEach((el, i) => { el.classList.toggle("on", i === k); el.classList.toggle("past", i < k); }); return k; };
const RANGES = [[6, 10], [11, 14], [18, 22], [28, 36]];

function readScroll() {
  const vh = innerHeight, m = {};
  for (const k in act) {
    const r = act[k].getBoundingClientRect();
    m[k] = { p: clamp(-r.top / (r.height - vh)), enter: clamp((vh - r.top) / vh), on: r.top < vh && r.bottom > 0, exit: clamp((vh - r.bottom) / vh) };
  }
  const v = visit.getBoundingClientRect(), d = doctors.getBoundingClientRect();
  const s = { light: m.light.p, lightTop: m.light.enter, scan: m.scan.p, scanPre: 0, scanOn: m.scan.on, servicesOn: m.services.on && m.light.p >= 0.94, journeyOn: m.journey.on, visitIn: clamp((vh - v.top) / vh) };
  s.serviceEff = hold(m.services.p, 6); s.stageEff = hold(m.journey.p, 4);

  // background: one colour story from top to bottom
  s.dusk = ss(0.45, 0.95, m.light.enter);
  let bg = lerpHex(TEAL, INK, s.dusk);
  if (m.light.p > 0.95) bg = along(SPECTRUM, s.serviceEff);
  if (m.scan.enter > 0) bg = lerpHex(SPECTRUM[5], ROOM, ss(0.25, 0.8, m.scan.enter));
  if (m.journey.enter > 0) bg = lerpHex(ROOM, STAGES[0], ss(0.3, 0.8, m.journey.enter));
  if (m.journey.p > 0) bg = along(STAGES, s.stageEff);
  if (v.top < vh * 1.2) bg = TEAL;
  s.bg = bg; s.scanMix = ss(0.4, 0.9, m.scan.enter) * (1 - ss(0.2, 0.7, m.journey.enter));
  const [r, g, b] = rgb(bg);
  body.classList.toggle("dark", 0.3 * r + 0.59 * g + 0.11 * b < 95 && d.top > 90);
  root.style.setProperty("--bg", bg);
  root.style.setProperty("--nav", d.top < 66 && d.bottom > 66 ? "#f2f6f4" : bg);

  if (m.light.on) lightCopy.style.setProperty("--in", ss(0.6, 1, m.light.enter) * (1 - ss(0.7, 0.8, m.light.p)));
  if (m.services.on) { const k = setPanels(sPanels, s.serviceEff); tabs.forEach((t, i) => { t.classList.toggle("on", i === k); t.setAttribute("aria-pressed", i === k); }); }
  if (m.journey.on) {
    const k = setPanels(jPanels, s.stageEff), x = Math.min(m.journey.p * 4, 3.999), f = x - Math.floor(x), [a, z] = RANGES[Math.floor(x)], next = RANGES[Math.floor(x) + 1];
    const wk = f < 0.68 || !next ? a + (z - a) * clamp(f / (next ? 0.68 : 0.9)) : z + (next[0] - z) * ss(0.68, 1, f);
    weekEl.textContent = Math.round(wk); needle.style.left = (wk / 40) * 100 + "%";
  }
  // nothing 3D is on screen while the doctors sheet covers everything
  s.idle = d.top <= 0 && d.bottom >= vh;
  return s;
}
tabs.forEach((t, i) => t.addEventListener("click", () => { const e = act.services; goTo(topOf(e) + ((i + 0.3) / 6) * (e.offsetHeight - innerHeight)); }));

/* ---------- small DOM details ---------- */
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.15 });
$$(".rise").forEach((e) => io.observe(e));

// topographic lines behind the doctors, like sound waves meeting tissue
{
  let d = "";
  for (let k = 0; k < 15; k++) {
    const R = 90 + k * 62; let pts = [];
    for (let i = 0; i <= 90; i++) {
      const a = (i / 90) * Math.PI * 2, r = R * (1 + 0.16 * Math.sin(a * 3 + k * 0.22) + 0.07 * Math.sin(a * 5 - k * 0.35));
      pts.push(`${(330 + k * 14 + Math.cos(a) * r * 1.25).toFixed(1)} ${(360 + k * 8 + Math.sin(a) * r).toFixed(1)}`);
    }
    d += `<path d="M${pts.join("L")}Z"/>`;
  }
  $(".contours").innerHTML = d;
}

/* ---------- loader ---------- */
const loader = $(".loader"), num = $(".loader b"), line = $(".lp");
let target = 0.15, shown = 0;
function openLoader() {
  if (loader.dataset.open) return; loader.dataset.open = 1;
  setTimeout(() => root.classList.add("entered"), reduced ? 0 : 1000);
  if (reduced) { loader.remove(); return; }
  const t0 = performance.now();
  (function step(now) {
    const p = clamp((now - t0) / 1100), e = p * p * p, R = 66 + e * Math.max(innerWidth, innerHeight) * 2.4, x = innerWidth / 2, y = innerHeight / 2 + 4;
    const v = [0, 1, 2, 0].map((i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3; return `${(x + Math.cos(a) * R).toFixed(1)}px ${(y + Math.sin(a) * R).toFixed(1)}px`; });
    loader.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${v.join(", ")})`;
    if (p < 1) requestAnimationFrame(step); else loader.remove();
  })(t0);
}

/* ---------- run ---------- */
let world = null;
async function boot() {
  const minimum = new Promise((r) => setTimeout(r, reduced ? 0 : 900));
  try {
    world = await createWorld({ canvas: $("#world"), reduced, onProgress: (p) => (target = 0.15 + p * 0.85) });
    root.classList.add("gl-title");
  } catch (e) { console.warn("3D unavailable, showing the page without it:", e); root.classList.add("no-gl"); }
  target = 1; await minimum;
  num.textContent = 100; line.style.strokeDashoffset = 0;
  setTimeout(() => { openLoader(); world?.start(); }, reduced ? 0 : 250);
  if (world) {
    world.loadRest().then(() => (window.__ready = true)).catch((e) => console.warn(e));
    let to; let lw = innerWidth;
    addEventListener("resize", () => { clearTimeout(to); to = setTimeout(() => { if (innerWidth !== lw || innerWidth > 900) { lw = innerWidth; world.resize(); } }, 120); });
  }
}
setTimeout(openLoader, 9000); // never trap a visitor behind the loader

let last = performance.now(), n = 0, acc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(raw, 0.05); last = now;
  lenis?.raf(now);
  if (loader.isConnected && !loader.dataset.open) { shown += (target - shown) * 0.12; num.textContent = Math.round(shown * 100); line.style.strokeDashoffset = 1 - shown; }
  const s = readScroll();
  if (world && !s.idle) { world.render(s, dt, now / 1000); if (window.__ready && !document.hidden) world.pace(raw); }
  acc += raw; if (++n === 30) { window.__fps = Math.round(30 / acc); window.__info = world?.info(); n = 0; acc = 0; }
}
requestAnimationFrame(frame);
boot();

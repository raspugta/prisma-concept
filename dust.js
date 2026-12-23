/*
  Dust-style GPU web components (recreated for this site).
  <dust-button shader="dust/aurora" effect="hoverglow ripple shimmer" href="tel:...">Label</dust-button>
  <dust-card shader="dust/crystalline" effect="hoverglow noisefog">...</dust-card>

  Theming with CSS custom properties on the element (or any ancestor):
    --dust-color, --dust-color-2, --dust-depth (0..1), --dust-radius (px),
    --dust-fx-noisefog (0..1), --dust-fx-shimmer (0..1)

  One shared WebGL context renders every surface; each element blits its
  frame into its own 2D canvas, so there is no per-element GL context.
*/

const VERT = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";
const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uHover;
uniform vec3 uC1; uniform vec3 uC2; uniform float uRipple; uniform vec2 uRippleAt;
uniform int uShader; uniform float uRadius; uniform float uDepth; uniform float uFog; uniform float uShimmer; uniform float uAlpha;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
float sdRound(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main(){
  vec2 fc = gl_FragCoord.xy; vec2 uv = fc / uRes; float asp = uRes.x / uRes.y;
  float d = sdRound(fc - uRes * 0.5, uRes * 0.5 - 1.0, uRadius);
  float mask = 1.0 - smoothstep(-1.0, 0.6, d);
  vec3 col;
  if (uShader == 1) {            // aurora
    float n = fbm(vec2(uv.x * asp * 0.9 + uTime * 0.07, uv.y * 1.4 - uTime * 0.05));
    float m = fbm(vec2(uv.x * asp * 1.7 - uTime * 0.04, uv.y * 2.2 + n));
    col = mix(uC1, uC2, smoothstep(0.25, 0.85, n * 0.7 + m * 0.5 + uv.x * 0.25));
  } else if (uShader == 2) {     // crystalline
    vec2 g = uv * vec2(asp, 1.0) * 5.0;
    float c = abs(fract(g.x + g.y * 0.6) - 0.5) + abs(fract(g.y - g.x * 0.4) - 0.5);
    col = mix(uC1, uC2, smoothstep(0.2, 0.9, c * 0.6 + fbm(g * 0.6 + uTime * 0.05) * 0.5));
  } else {                       // solid / bevel
    col = mix(uC1, uC2, uv.y * 0.35);
  }
  // bevel: light from the top edge, darker toward the bottom
  float rim = smoothstep(-5.0, 0.0, d);
  col *= 1.0 + uDepth * (uv.y - 0.5) * 0.55;
  col += uDepth * 0.16 * rim * smoothstep(0.4, 1.0, uv.y);
  // noise fog
  col += (fbm(uv * vec2(asp, 1.0) * 3.5 + vec2(uTime * 0.12, -uTime * 0.08)) - 0.5) * 0.16 * uFog;
  // hover glow that follows the pointer
  float gd = distance(fc, uMouse) / max(uRes.y, 40.0);
  col += exp(-gd * gd * 0.35) * 0.28 * uHover;
  // shimmer sweep
  float s = uv.x + uv.y * 0.35 - fract(uTime * 0.18) * 2.4 + 0.6;
  col += exp(-s * s * 90.0) * 0.22 * uShimmer;
  // ripple
  float rr = uRipple * max(uRes.x, uRes.y) * 1.3;
  col += smoothstep(10.0, 0.0, abs(distance(fc, uRippleAt) - rr)) * (1.0 - uRipple) * 0.45;
  gl_FragColor = vec4(col * mask, mask) * uAlpha;
}`;

let gl, glCanvas, prog, loc = {}, items = new Set(), running = false;
const SHADERS = { "dust/solid": 0, "dust/bevel": 0, "dust/aurora": 1, "dust/crystalline": 2 };

function initGL() {
  if (gl) return true;
  glCanvas = document.createElement("canvas");
  gl = glCanvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) return false;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog); gl.useProgram(prog);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  ["uRes", "uTime", "uMouse", "uHover", "uC1", "uC2", "uRipple", "uRippleAt", "uShader", "uRadius", "uDepth", "uFog", "uShimmer", "uAlpha"]
    .forEach((n) => (loc[n] = gl.getUniformLocation(prog, n)));
  return true;
}

function hexToRgb(v, fb) {
  v = (v || "").trim(); if (!v) return fb;
  const c = document.createElement("canvas").getContext("2d"); c.fillStyle = v; const h = c.fillStyle;
  if (h[0] === "#") { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  const m = h.match(/[\d.]+/g); return m ? [m[0] / 255, m[1] / 255, m[2] / 255] : fb;
}

const t0 = performance.now();
function loop() {
  running = items.size > 0;
  if (!running) return;
  requestAnimationFrame(loop);
  const t = (performance.now() - t0) / 1000;
  for (const el of items) el._frame(t);
}

class DustElement extends HTMLElement {
  connectedCallback() {
    if (this._ready) return; this._ready = true;
    if (/[?&]print\b/.test(location.search) || !initGL()) return; // CSS fallback styling stays (also used for the PDF capture)
    this.classList.add("dust-on");
    this._cv = document.createElement("canvas"); this._cv.className = "dust-surface"; this._cv.setAttribute("aria-hidden", "true");
    this._ctx = this._cv.getContext("2d");
    this.prepend(this._cv);
    this.fx = new Set((this.getAttribute("effect") || "").split(/\s+/).filter(Boolean));
    this.shader = SHADERS[this.getAttribute("shader")] ?? 0;
    this.st = { hover: 0, hoverT: 0, mx: -999, my: -999, ripple: 1, rx: 0, ry: 0, visible: false, dirty: true };
    this._readStyle(); this._resize();
    new ResizeObserver(() => { this._resize(); this.st.dirty = true; }).observe(this);
    new IntersectionObserver(([e]) => (this.st.visible = e.isIntersecting)).observe(this);
    this.addEventListener("pointermove", (e) => { const r = this.getBoundingClientRect(); this.st.mx = (e.clientX - r.left) * this._dpr; this.st.my = (r.bottom - e.clientY) * this._dpr; });
    this.addEventListener("pointerenter", () => (this.st.hoverT = 1));
    this.addEventListener("pointerleave", () => (this.st.hoverT = 0));
    this.addEventListener("focus", () => (this.st.hoverT = 1));
    this.addEventListener("blur", () => (this.st.hoverT = 0));
    if (this.fx.has("ripple")) this.addEventListener("pointerdown", (e) => {
      const r = this.getBoundingClientRect(); this.st.ripple = 0; this.st.rx = (e.clientX - r.left) * this._dpr; this.st.ry = (r.bottom - e.clientY) * this._dpr;
    });
    items.add(this); if (!running) loop();
  }
  disconnectedCallback() { items.delete(this); }
  _readStyle() {
    const cs = getComputedStyle(this);
    this.c1 = hexToRgb(cs.getPropertyValue("--dust-color"), [0.05, 0.42, 0.4]);
    this.c2 = hexToRgb(cs.getPropertyValue("--dust-color-2"), this.c1);
    this.depth = parseFloat(cs.getPropertyValue("--dust-depth")) || 0.3;
    this.radius = parseFloat(cs.getPropertyValue("--dust-radius")); if (isNaN(this.radius)) this.radius = 999;
    this.fog = this.fx.has("noisefog") ? parseFloat(cs.getPropertyValue("--dust-fx-noisefog")) || 0.5 : 0;
    this.shimmer = this.fx.has("shimmer") ? parseFloat(cs.getPropertyValue("--dust-fx-shimmer")) || 0.7 : 0;
  }
  _resize() {
    this._dpr = Math.min(devicePixelRatio || 1, 2);
    const r = this.getBoundingClientRect();
    this._w = Math.max(1, Math.round(r.width * this._dpr)); this._h = Math.max(1, Math.round(r.height * this._dpr));
    this._cv.width = this._w; this._cv.height = this._h;
  }
  get alwaysAnimate() { return this.hasAttribute("animated"); }
  _frame(t) {
    const s = this.st; if (!s.visible) return;
    s.hover += (s.hoverT - s.hover) * 0.12;
    if (s.ripple < 1) s.ripple = Math.min(1, s.ripple + 0.022);
    const idle = !this.alwaysAnimate && s.hover < 0.003 && s.hoverT === 0 && s.ripple >= 1 && !s.dirty;
    if (idle) return;
    // cards fade their surface in on hover; buttons are always opaque
    const alpha = this.tagName === "DUST-CARD" ? s.hover : 1;
    s.dirty = false;
    const w = this._w, h = this._h;
    if (glCanvas.width < w || glCanvas.height < h) { glCanvas.width = Math.max(glCanvas.width, w); glCanvas.height = Math.max(glCanvas.height, h); }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.uRes, w, h); gl.uniform1f(loc.uTime, t);
    gl.uniform2f(loc.uMouse, s.mx, s.my); gl.uniform1f(loc.uHover, this.fx.has("hoverglow") ? s.hover : 0);
    gl.uniform3fv(loc.uC1, this.c1); gl.uniform3fv(loc.uC2, this.c2);
    gl.uniform1f(loc.uRipple, s.ripple); gl.uniform2f(loc.uRippleAt, s.rx, s.ry);
    gl.uniform1i(loc.uShader, this.shader); gl.uniform1f(loc.uRadius, Math.min(this.radius * this._dpr, h / 2));
    gl.uniform1f(loc.uDepth, this.depth); gl.uniform1f(loc.uFog, this.fog); gl.uniform1f(loc.uShimmer, this.shimmer); gl.uniform1f(loc.uAlpha, alpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this._ctx.clearRect(0, 0, w, h);
    this._ctx.drawImage(glCanvas, 0, glCanvas.height - h, w, h, 0, 0, w, h);
  }
}

class DustButton extends DustElement {
  connectedCallback() {
    super.connectedCallback();
    if (!this.hasAttribute("tabindex")) this.tabIndex = 0;
    const href = this.getAttribute("href");
    this.setAttribute("role", href ? "link" : "button");
    const go = () => { if (href) { if (href.startsWith("#")) document.querySelector(href)?.scrollIntoView({ behavior: "smooth" }); else location.href = href; } };
    this.addEventListener("click", go);
    this.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  }
}
class DustCard extends DustElement {}

customElements.define("dust-button", DustButton);
customElements.define("dust-card", DustCard);

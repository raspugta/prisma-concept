// One continuous WebGL scene behind the whole page.
// The DOM decides where things go: every [data-slot] element is a stand-in whose
// on-screen box is turned into a 3D position, so layout stays in CSS.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export const SPECTRUM = ["#ff8f78", "#ffb761", "#ffdf73", "#93d9a4", "#83cbef", "#bda9f6"];
export const STAGES = ["#ffc4c9", "#d8ec8c", "#ffe07a", "#bfe3dc"];

const CAM_Z = 10, FOV = 30, WORLD_H = 2 * CAM_Z * Math.tan((FOV * Math.PI) / 360);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export async function createWorld({ canvas, reduced, onProgress }) {
  const mobile = matchMedia("(max-width: 900px)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.localClippingEnabled = true;
  let dpr = Math.min(devicePixelRatio, mobile ? 1.6 : 1.75);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#1fb6ad");
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.z = CAM_Z;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-3, 5, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.5); rim.position.set(4, 2, -3); scene.add(rim);

  /* ---------- loading ---------- */
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  let done = 0; const FIRST = 2;
  const tick = (p) => p.then((r) => { onProgress(++done / FIRST); return r; });
  const load = (n) => gltf.loadAsync(`assets/models/${n}.glb`).then((g) => g.scene);

  // centre a model and scale it to unit radius, inside a pivot we can animate
  function pivot(obj, size, centre) {
    const box = new THREE.Box3().setFromObject(obj), c = centre || box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const k = 2 / (size || Math.max(s.x, s.y));
    obj.position.sub(c).multiplyScalar(k); obj.scale.multiplyScalar(k);
    const inner = new THREE.Group(), outer = new THREE.Group();
    inner.add(obj); outer.add(inner); outer.visible = false; outer.userData.inner = inner;
    scene.add(outer);
    return outer;
  }

  const [hdr, prismScene] = await Promise.all([
    tick(new RGBELoader().loadAsync("assets/polyhaven/studio_small_09_512.hdr")),
    tick(load("prism")),
  ]);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(hdr).texture; pm.dispose(); hdr.dispose();

  /* ---------- prism ---------- */
  prismScene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === "glass") {
      o.material = new THREE.MeshPhysicalMaterial({
        transmission: 1, roughness: 0.03, thickness: 0.9, ior: 1.42, dispersion: mobile ? 0 : 5, envMapIntensity: 1.1,
        attenuationColor: new THREE.Color("#dffcf6"), attenuationDistance: 6, iridescence: 0.5, iridescenceIOR: 1.3,
      });
    } else if (o.material.name === "gold") o.material.envMapIntensity = 1.5;
  });
  const prism = pivot(prismScene, 3.1);

  /* ---------- hero headline, drawn into the scene so the glass really refracts it ---------- */
  const h1 = document.querySelector(".hero h1");
  const title = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    // glass only refracts the opaque queue, so stay in it (transparent: false) but still blend the soft glyph edges
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, toneMapped: false }));
  title.position.z = -1.3; title.renderOrder = -1; scene.add(title);
  let titleBox = null;
  function drawTitle() {
    const r = h1.getBoundingClientRect(), k = Math.min(2, 4096 / r.width), pad = r.height * 0.12;
    const c = document.createElement("canvas"); c.width = r.width * k; c.height = (r.height + pad * 2) * k;
    const g = c.getContext("2d"), cs = getComputedStyle(h1), fs = parseFloat(cs.fontSize);
    g.scale(k, k); g.fillStyle = "#fff"; g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.textBaseline = "alphabetic";
    const m = g.measureText("H"), up = m.fontBoundingBoxAscent, dn = m.fontBoundingBoxDescent;
    // place each glyph exactly where the browser laid it out
    const w = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n; (n = w.nextNode()); ) for (let i = 0; i < n.length; i++) {
      range.setStart(n, i); range.setEnd(n, i + 1);
      const b = range.getBoundingClientRect(); if (!b.width) continue;
      g.fillText(n.data[i], b.left - r.left, (b.top + b.bottom) / 2 - r.top + pad + (up - dn) / 2);
    }
    title.material.map?.dispose();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    title.material.map = t; title.material.needsUpdate = true;
    titleBox = { w: r.width, h: r.height + pad * 2, pad, fs };
  }
  await document.fonts.load('800 80px "Rethink Sans"').catch(() => {});

  /* ---------- light: a white beam in, six colours out ---------- */
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { uO: { value: new THREE.Vector2() }, uIn: { value: 0 }, uOut: { value: 0 }, uOpen: { value: 0 }, uFill: { value: 0 }, uT: { value: 0 }, uV: { value: 0 }, uHalf: { value: new THREE.Vector2(1, 1) },
      uC: { value: SPECTRUM.map((c) => new THREE.Color(c)) } },
    vertexShader: "varying vec2 p; uniform vec2 uHalf; void main(){ p = position.xy * uHalf * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 p; uniform vec2 uO, uHalf; uniform float uIn, uOut, uOpen, uFill, uT, uV; uniform vec3 uC[6];
      void main(){
        // uV turns the picture 90 degrees on tall screens, so the light falls from the top
        vec2 q = p - uO, o = q; q = mix(q, vec2(-q.y, q.x), uV);
        float L = mix(uHalf.x, uHalf.y, uV) * 1.6;
        float aa = fwidth(q.y);
        // incoming beam
        float w = 0.045, Lx = uHalf.x * 1.6, head = -Lx + uIn * Lx;
        float d = abs(o.y - o.x * -0.16), ab = fwidth(o.y);
        float b = (1.0 - smoothstep(w - ab, w + ab, d)) * step(o.x, min(head, 0.0));
        float glow = exp(-d * 5.0) * 0.35 * step(o.x, min(head, 0.0));
        vec3 col = vec3(1.0); float a = max(b, glow);
        // outgoing fan
        float A = mix(0.30, 1.62, uOpen), ang = atan(-q.y, q.x) - 0.06 * (1.0 - uOpen);
        float f = (ang / A) * 0.5 + 0.5, r = length(q);
        float e = fwidth(f);
        float inF = smoothstep(0.0, e, f) * smoothstep(1.0, 1.0 - e, f) * step(0.0, q.x) * (1.0 - smoothstep(uOut * L * 1.3 - 0.4, uOut * L * 1.3, r));
        int i = int(clamp(floor(f * 6.0), 0.0, 5.0)); vec3 c = uC[0];
        for (int k = 0; k < 6; k++) if (k == i) c = uC[k];
        c *= 0.97 + 0.05 * sin(r * 2.2 - uT * 2.4 + float(i));
        col = mix(col, c, inF); a = max(a, inF);
        // the first colour floods the screen and becomes the first service
        float fl = 1.0 - smoothstep(uFill * L * 2.2 - aa * 2.0, uFill * L * 2.2, r); fl *= step(0.001, uFill);
        col = mix(col, uC[0], fl); a = max(a, fl);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`,
  }));
  beam.position.z = -0.9; beam.renderOrder = 1; beam.visible = false; scene.add(beam);

  /* ---------- 4D scan: fan of sound with speckle ---------- */
  const fanMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 }, uP: { value: 0 }, uA: { value: 0.62 } },
    vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      varying vec2 v; uniform float uT, uP, uA;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 q = vec2((v.x - 0.5) * 2.0, 1.22 - v.y); float r = length(q), a = atan(q.x, q.y);
        float e = fwidth(a) * 1.5;
        float m = smoothstep(uA, uA - e, abs(a)) * smoothstep(0.24, 0.245, r) * smoothstep(1.2, 1.195, r);
        float sp = n(vec2(a * 90.0, r * 46.0)) * n(vec2(a * 34.0 + 9.0, r * 120.0 - uT * 0.4));
        float tissue = smoothstep(0.35, 0.8, n(vec2(a * 5.0, r * 7.0 + 3.0)));
        float ring = smoothstep(0.985, 1.0, sin(r * 52.0)) * 0.10;
        float sweep = exp(-pow((a - mix(-uA, uA, fract(uT * 0.16))) * 16.0, 2.0)) * 0.22;
        float edge = smoothstep(uA - 0.012, uA, abs(a)) * 0.5;
        float I = sp * (0.18 + 0.5 * tissue) + ring + sweep + edge;
        gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.34), vec3(0.45, 0.95, 0.88), clamp(sweep * 4.0 + edge, 0.0, 1.0)) * I, m * uP);
      }`,
  });
  const fan = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.22), fanMat); fan.visible = false; scene.add(fan);
  const clip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  const skin = new THREE.MeshPhysicalMaterial({ color: 0xcf8a50, roughness: 0.78, specularIntensity: 0.45, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffd3a3), envMapIntensity: 0.12, vertexColors: true, clippingPlanes: [clip], side: THREE.DoubleSide });

  // baked occlusion drives the classic 3D-ultrasound ramp: near-black folds, amber skin, pale highlights
  skin.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `
      float ao = pow(clamp(vColor.r, 0.0, 1.0), 1.7);
      diffuseColor.rgb = mix(vec3(0.05, 0.012, 0.004), mix(vec3(0.30, 0.085, 0.02), vec3(0.80, 0.40, 0.17), smoothstep(0.35, 1.0, ao)), smoothstep(0.0, 0.6, ao));`);
  };

  /* ---------- everything else streams in after the hero is up ---------- */
  const services = Array(6).fill(null), stages = Array(4).fill(null);
  let fetus = null, scanProbe = null;
  const quality = (o) => o.traverse((m) => { if (m.isMesh && m.material.map) m.material.map.anisotropy = 4; });

  async function loadRest() {
    const jobs = [
      load("probe").then((m) => {
        const cloned = m.clone();
        services[0] = pivot(m, 3.1, new THREE.Vector3(0, 0.15, 0)); // frame the handpiece, let the cable run out of shot
        scanProbe = new THREE.Group(); scanProbe.add(cloned); scanProbe.visible = false; scene.add(scanProbe);
      }),
      load("fetus").then((m) => {
        let g; m.traverse((o) => { if (o.isMesh) g = o; }); g.material = skin;
        fetus = pivot(m); skin.needsUpdate = true;
      }),
      load("console").then((m) => { services[1] = pivot(m); }),
      load("uterus").then((m) => {
        m.traverse((o) => { if (o.isMesh) { const p = new THREE.MeshPhysicalMaterial({ color: o.material.color, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }); if (o.material.name === "porcelain") p.color.set("#f0998c"); o.material = p; } });
        services[2] = pivot(m);
      }),
      Promise.all([load("xray"), texLoader.loadAsync("assets/img/xray-hand.webp")]).then(([m, t]) => {
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; t.repeat.y = 0.92; t.offset.y = 0.04;
        m.traverse((o) => {
          if (!o.isMesh) return;
          if (o.material.name === "film") o.material = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
          if (o.material.name === "lightbox") o.material = new THREE.MeshBasicMaterial({ color: 0xf3fcff, toneMapped: false });
        });
        services[3] = pivot(m);
      }),
      load("otoscope").then((m) => { services[4] = pivot(m); }),
      load("microscope").then((m) => { quality(m); services[5] = pivot(m); }),
      ...["lychee", "lime", "bananas", "basket"].map((n, i) => load(n).then((m) => { quality(m); stages[i] = pivot(m); })),
    ];
    await Promise.allSettled(jobs);

    // the console's screen shows a live-looking still of the real scan
    if (services[1] && fetus) {
      const rt = new THREE.WebGLRenderTarget(944, 600, { samples: 4, colorSpace: THREE.SRGBColorSpace }), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(30, 944 / 600, 0.1, 20);
      s.background = new THREE.Color(0x020303); s.environment = scene.environment; c.position.z = 5;
      const f2 = fetus.clone(true); f2.visible = true; f2.position.set(0, -0.2, 0); f2.rotation.set(0.1, 0, 0.1); f2.scale.setScalar(1);
      f2.traverse((o) => { if (o.isMesh) { o.material = skin.clone(); o.material.clippingPlanes = null; } });
      const fan2 = fan.clone(); fan2.material = fanMat.clone(); fan2.material.uniforms.uP.value = 1; fan2.visible = true; fan2.scale.setScalar(2.1); fan2.position.z = -0.8;
      const l = new THREE.DirectionalLight(0xffe0b8, 3); l.position.set(-2, 3, 2.6); s.add(f2, fan2, l);
      renderer.setRenderTarget(rt); renderer.render(s, c); renderer.setRenderTarget(null);
      rt.texture.repeat.y = -1; rt.texture.offset.y = 1; // glTF UVs run top-down
      services[1].traverse((o) => { if (o.isMesh && o.material.name === "screen") o.material = new THREE.MeshBasicMaterial({ map: rt.texture }); });
    }
    // compile shaders and upload textures now, so nothing hitches on first scroll
    await renderer.compileAsync(scene, camera).catch(() => {});
    scene.traverse((o) => { for (const k of ["map", "normalMap", "roughnessMap", "metalnessMap"]) if (o.material?.[k]) renderer.initTexture(o.material[k]); });
  }

  /* ---------- layout helpers ---------- */
  let W = 1, H = 1, unit = 1;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight; unit = WORLD_H / H;
    renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    drawTitle();
  }
  const slots = Object.fromEntries([...document.querySelectorAll("[data-slot]")].map((e) => [e.dataset.slot, e]));
  const at = (name) => {
    const r = slots[name].getBoundingClientRect();
    return { x: (r.left + r.width / 2 - W / 2) * unit, y: (H / 2 - r.top - r.height / 2) * unit, s: (Math.min(r.width, r.height) / 2) * unit, w: r.width * unit, h: r.height * unit };
  };

  /* ---------- pointer: parallax everywhere, drag to spin on .grab slots ---------- */
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 }, spin = { v: 0, a: 0, drag: false, px: 0 };
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") { ptr.tx = (e.clientX / innerWidth - 0.5) * 2; ptr.ty = (e.clientY / innerHeight - 0.5) * 2; }
    if (spin.drag) { spin.v = (e.clientX - spin.px) * 0.009; spin.a += spin.v; spin.px = e.clientX; }
  });
  document.querySelectorAll(".slot.grab").forEach((el) => el.addEventListener("pointerdown", (e) => { spin.drag = true; spin.px = e.clientX; }));
  for (const n of ["pointerup", "pointercancel"]) addEventListener(n, () => (spin.drag = false));

  // models that share a pinned stage roll past each other like beads on a string
  const POSE = [[0.12, -0.5, 0.16], [0.22, -0.5, 0], [0.05, -0.35, 0.05], [0.02, -0.5, 0.03], [0.1, 0.35, 0.18], [0.18, -0.7, 0]];
  const FIT = [1.05, 0.98, 1.08, 1.0, 1.0, 1.0];
  const SPOSE = [[0.1, 0, 0.15], [0.35, 0.4, 0.5], [0.1, 0.5, -0.1], [0.5, -0.5, 0]], SFIT = [0.9, 0.9, 0.96, 0.92];
  function roll(list, eff, slot, pose, fit, t, active) {
    const p = active && at(slot);
    list.forEach((m, i) => {
      if (!m) return;
      const off = i - eff; m.visible = !!active && Math.abs(off) < 0.98;
      if (!m.visible) return;
      const [rx, ry, rz] = pose[i], s = p.s * fit[i];
      m.position.set(p.x + off * off * p.s * 0.7, p.y - off * WORLD_H * 1.15 + Math.sin(t * 0.9 + i) * 0.04 * s, 0);
      m.scale.setScalar(s * (1 - Math.abs(off) * 0.25));
      m.rotation.set(rx + ptr.y * 0.14, ry + ptr.x * 0.3 + off * 2.6 + spin.a + Math.sin(t * 0.45) * 0.14, rz + off * 0.7);
    });
  }

  const bg = new THREE.Color(), c2 = new THREE.Color(), white = new THREE.Color(0xffffff), warm = new THREE.Color(0xffdcae);
  let intro = reduced ? 1 : 0, introOn = reduced;

  /* s = scroll state from main.js */
  function render(s, dt, t) {
    if (reduced) t = 0;
    const kf = 1 - Math.exp(-dt * 5);
    if (!reduced) { ptr.x += (ptr.tx - ptr.x) * kf; ptr.y += (ptr.ty - ptr.y) * kf; }
    if (!spin.drag) { spin.a += spin.v; spin.v *= 0.94; spin.a *= 1 - dt * 0.7; }
    if (introOn && intro < 1) intro = Math.min(1, intro + dt / 1.9);
    const io = 1 - Math.pow(1 - intro, 4);

    bg.set(s.bg); scene.background.copy(bg);
    const sc = s.scanMix; // 0 = daylight studio, 1 = dark scan room
    key.color.copy(white).lerp(warm, sc); key.intensity = mix(1.6, 1.9, sc); key.position.set(mix(-3, -2.2, sc), mix(5, 3.2, sc), mix(5, 2.8, sc));
    rim.color.copy(white).lerp(c2.set(0xffa860), sc); rim.intensity = mix(0.5, 1.5, sc);

    /* headline */
    const hr = h1.getBoundingClientRect();
    title.visible = hr.bottom > -50 && s.light < 0.5;
    if (title.visible && titleBox) {
      const k = ((CAM_Z + 1.3) / CAM_Z) * unit;
      title.scale.set(titleBox.w * k, titleBox.h * k, 1);
      title.position.x = (hr.left + hr.width / 2 - W / 2) * k;
      title.position.y = (H / 2 - hr.top - hr.height / 2) * k - (1 - io) * 2.4;
      title.material.color.set(s.bg).lerp(c2.set(0x04211f), 1 - s.dusk).lerp(white, s.dusk);
    }

    /* prism: hero -> centre of the beam -> back again for the visit section */
    const L = s.light, inVisit = s.visitIn > 0.02, P = prism, tall = W / H < 0.85;
    P.visible = (s.lightTop > -0.02 && L < 0.94) || inVisit;
    if (P.visible) {
      const e = ss(0, 0.26, L), a = at(inVisit ? "visit" : "hero"), inner = P.userData.inner;
      const O = tall ? { x: 0, y: -WORLD_H * 0.02 } : { x: -W * unit * 0.04, y: WORLD_H * 0.15 };
      const cs = tall ? 0.72 : 0.92;
      if (inVisit) { P.position.set(a.x, a.y, 0); P.scale.setScalar(a.s * 0.95); }
      else {
        // before the pin starts the hero slot scrolls away: take over smoothly from wherever it is
        const pre = ss(0.0, 1.0, s.lightTop); // light section rising into view
        const m = Math.max(pre * 0.999, e);
        P.position.set(mix(a.x, O.x, m), mix(a.y, O.y, m) + (1 - io) * 3, 0);
        P.scale.setScalar(mix(a.s, cs, m) * mix(0.6, 1, io) * (1 + ss(0.72, 0.94, L) * 0.4));
        inner.userData.m = m;
      }
      const m = inVisit ? 0 : inner.userData.m;
      const idle = Math.sin(t * 0.5) * 0.35;
      inner.rotation.set(mix(0.08 + ptr.y * 0.18, 0, m), mix(-0.42 + idle + ptr.x * 0.4 + (1 - io) * -3.2, Math.PI * 2 - 0.12 + ptr.x * 0.1, m), mix(0.1, 0, m));
      beam.visible = !inVisit && L > 0.03;
      if (beam.visible) {
        const u = beam.material.uniforms, z = (CAM_Z + 0.9) / CAM_Z;
        beam.scale.set(W * unit * z, H * unit * z, 1); u.uHalf.value.set((W * unit * z) / 2, (H * unit * z) / 2);
        u.uO.value.set(P.position.x * z, P.position.y * z);
        u.uV.value = tall ? 1 : 0; u.uT.value = t;
        u.uIn.value = ss(0.03, 0.2, L); u.uOut.value = ss(0.19, 0.4, L); u.uOpen.value = ss(0.62, 0.86, L) * 0.7; u.uFill.value = Math.pow(ss(0.74, 0.96, L), 1.6);
      }
    } else beam.visible = false;

    /* pinned carousels */
    roll(services, s.serviceEff, "services", POSE, FIT, t, s.servicesOn);
    roll(stages, s.stageEff, "journey", SPOSE, SFIT, t, s.journeyOn);

    /* 4D scan */
    const on = s.scanOn; fan.visible = on;
    if (fetus) fetus.visible = on; if (scanProbe) scanProbe.visible = on;
    if (on) {
      const a = at("scan"), p = s.scan, fw = Math.min(a.w * 0.5, a.h * 0.62);
      const drop = (1 - ss(0, 0.16, p)) * 1.6 * (1 - s.scanPre);
      fan.scale.setScalar(fw); fan.position.set(a.x, a.y - a.h * 0.02 - fw * 0.06, -0.7);
      fanMat.uniforms.uT.value = t; fanMat.uniforms.uP.value = ss(0.02, 0.2, p);
      const top = fan.position.y + fw * 0.61;
      if (scanProbe) {
        const k = fw * 0.2; scanProbe.scale.setScalar(k);
        scanProbe.position.set(a.x, top + k * 0.62 + drop, -0.4);
        scanProbe.rotation.set(0.12, Math.sin(t * 0.5) * 0.12 + ptr.x * 0.15, Math.sin(p * 9) * 0.05);
      }
      if (fetus) {
        const k = fw * 0.55; fetus.scale.setScalar(k);
        fetus.position.set(a.x, a.y - fw * 0.14, 0);
        fetus.rotation.set(0.12 + ptr.y * 0.12, (reduced ? 0 : Math.sin(t * 0.4) * 0.2) + ptr.x * 0.25, 0.1);
        clip.constant = p > 0.62 ? 99 : a.x - k * 1.1 + ss(0.14, 0.62, p) * k * 2.2;
      }
    }
    renderer.render(scene, camera);
  }

  // if the device can't hold about 24 fps (a plain 30 Hz cap is fine), lower the resolution a step at a time
  let slow = 0;
  function pace(dt) {
    slow = dt > 0.042 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 45 && dpr > 1) { dpr = Math.max(1, dpr - 0.3); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); slow = 0; }
  }

  resize();
  return { render, resize, pace, loadRest, start: () => (introOn = true), info: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, dpr }) };
}

/* ============================================================
   BLACKTIDE — an original arcade military FPS in Three.js
   Single-file game logic. No modules, classic script.
   ============================================================ */
(function () {
'use strict';

/* ---------------- utils ---------------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const $ = (id) => document.getElementById(id);

window.__errors = window.__errors || [];
window.addEventListener('error', (e) => window.__errors.push(String(e.message)));

/* ---------------- constants ---------------- */
const MAP = 160, HALF = MAP / 2;
const WALL_H = 6;
const PLAYER_R = 0.45, EYE = 1.7, EYE_CROUCH = 1.15;
const GRAV = 22, JUMP_V = 7.4, STEP_UP = 0.85;
const SPEED_WALK = 5.2, SPEED_SPRINT = 7.6, SPEED_ADS = 3.3, SPEED_CROUCH = 2.6;

const WEAPONS = [
  { name: 'VX-9 CARBINE',  auto: true,  dmg: 33, mag: 30, reserve: 180, rpm: 760, reload: 1.8,
    spread: 0.014, adsSpread: 0.0045, adsFov: 46, pellets: 1,
    kickP: 0.014, kickY: 0.005, kickGun: 0.055, sndF: 1500, sndV: 0.85, tracer: 0xffcf7d, tLen: 70 },
  { name: 'BREACHER-12',   auto: false, dmg: 13, mag: 7,  reserve: 48,  rpm: 130, reload: 2.6,
    spread: 0.030, adsSpread: 0.020, adsFov: 52, pellets: 8,
    kickP: 0.05,  kickY: 0.02,  kickGun: 0.13,  sndF: 850,  sndV: 1.0,  tracer: 0xffb066, tLen: 26 },
  { name: 'MK-II SIDEARM', auto: false, dmg: 38, mag: 12, reserve: 999, rpm: 420, reload: 1.4,
    spread: 0.02,  adsSpread: 0.007, adsFov: 55, pellets: 1,
    kickP: 0.022, kickY: 0.008, kickGun: 0.07,  sndF: 2100, sndV: 0.75, tracer: 0xffd9a0, tLen: 50 },
];

const ENEMY_TINTS = [0x6b6f5a, 0x54637a, 0x7a5a48, 0x5d5a6e];
const ENEMY_NAMES = ['VIPER', 'RATTLESNAKE', 'IRONSIDE', 'GHOST', 'KESTREL', 'MAGPIE', 'DREDGE', 'HARROW'];

/* ---------------- audio (all synthesized) ---------------- */
const AudioSys = {
  ctx: null, master: null, noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.wind();
  },
  wind() {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = this.ctx.createGain(); g.gain.value = 0.035;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
  },
  burst(freq, q, dur, vol, type) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = rand(0.9, 1.1);
    const f = this.ctx.createBiquadFilter(); f.type = type || 'lowpass';
    f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  },
  tone(freq, dur, vol, type, slideTo) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  shot(w, vol) {
    this.burst(w.sndF, 0.7, 0.11, 0.5 * vol);
    this.burst(w.sndF * 0.4, 0.5, 0.2, 0.3 * vol);
    this.tone(150, 0.09, 0.4 * vol, 'square', 55);
  },
  enemyShot(dist) {
    const v = clamp(1 - dist / 70, 0.12, 1) * 0.55;
    this.burst(900, 0.7, 0.1, 0.4 * v);
    this.tone(120, 0.07, 0.2 * v, 'square', 50);
  },
  hitmarker() { this.tone(1350, 0.05, 0.22, 'sine'); },
  killConfirm() { this.tone(880, 0.07, 0.2, 'sine'); setTimeout(() => this.tone(1320, 0.09, 0.2, 'sine'), 70); },
  headshot() { this.tone(1600, 0.06, 0.24, 'triangle'); setTimeout(() => this.tone(2100, 0.08, 0.2, 'triangle'), 60); },
  click() { this.burst(2600, 2, 0.03, 0.25, 'bandpass'); },
  reloadSound() {
    this.burst(2200, 3, 0.03, 0.3, 'bandpass');
    setTimeout(() => this.burst(1600, 3, 0.03, 0.3, 'bandpass'), 140);
    setTimeout(() => this.burst(2400, 3, 0.04, 0.35, 'bandpass'), 420);
  },
  hurt() { this.burst(500, 0.6, 0.16, 0.4); this.tone(90, 0.14, 0.3, 'sine', 60); },
  death() { this.burst(300, 0.5, 0.5, 0.6); this.tone(70, 0.5, 0.45, 'sine', 35); },
  pickup() { this.tone(760, 0.08, 0.22, 'sine', 1200); },
  swap() { this.burst(1800, 3, 0.04, 0.25, 'bandpass'); },
  waveHorn() { this.tone(220, 0.7, 0.3, 'sawtooth', 180); this.tone(330, 0.7, 0.18, 'sawtooth', 260); },
};

/* ---------------- three.js setup ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0e16);
scene.fog = new THREE.FogExp2(0x1c2230, 0.0068);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 600);
camera.rotation.order = 'YXZ';
scene.add(camera);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  resizePost();
});

/* lights */
const hemi = new THREE.HemisphereLight(0x3c4c6e, 0x14100c, 0.5);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0x9db4ff, 2.6);
moon.position.set(45, 70, 25);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.left = -95; moon.shadow.camera.right = 95;
moon.shadow.camera.top = 95; moon.shadow.camera.bottom = -95;
moon.shadow.camera.far = 260;
moon.shadow.bias = -0.0002;
moon.shadow.normalBias = 0.02;
moon.shadow.radius = 6;
moon.shadow.blurSamples = 12;
scene.add(moon);

/* ---- procedural noise (seeded gradient noise + tileable fbm) ---- */
function noise2Factory(seed) {
  let s = (seed >>> 0) || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y) {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    const g = (h, dx, dy) => {
      switch (h & 3) { case 0: return dx + dy; case 1: return -dx + dy; case 2: return dx - dy; default: return -dx - dy; }
    };
    return lerp(lerp(g(aa, x, y), g(ba, x - 1, y), u), lerp(g(ab, x, y - 1), g(bb, x - 1, y - 1), u), v) * 0.7;
  }
  function fbm(x, y, oct) {
    let a = 0, amp = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { a += amp * noise(x * f, y * f); f *= 2; amp *= 0.5; }
    return a;
  }
  return { noise, fbm };
}
function tileFbm(nz, u, v, scale, oct) {
  const a = nz.fbm(u * scale, v * scale, oct);
  const b = nz.fbm((u - 1) * scale, v * scale, oct);
  const c = nz.fbm(u * scale, (v - 1) * scale, oct);
  const d = nz.fbm((u - 1) * scale, (v - 1) * scale, oct);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/* pixel-level texture builder (linear data; set colorSpace for albedo) */
function pixelTexture(size, fn) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = p[0]; img.data[i + 1] = p[1]; img.data[i + 2] = p[2]; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function heightToNormalTex(size, heightFn, strength) {
  return pixelTexture(size, (u, v) => {
    const e = 1 / size;
    const hL = heightFn(Math.max(0, u - e), v), hR = heightFn(Math.min(1, u + e), v);
    const hD = heightFn(u, Math.max(0, v - e)), hU = heightFn(u, Math.min(1, v + e));
    let nx = (hL - hR) * strength, ny = (hD - hU) * strength, nz = 1;
    const inv = 1 / Math.hypot(nx, ny, nz);
    return [(nx * inv * 0.5 + 0.5) * 255, (ny * inv * 0.5 + 0.5) * 255, (nz * inv * 0.5 + 0.5) * 255];
  });
}

/* fake subsurface scattering: translucent rim where light opposes the viewer (Standard/Physical only) */
const SSS_LIGHT_DIR = new THREE.Vector3(45, 70, 25).normalize();
const SSS_LIGHT_STR = SSS_LIGHT_DIR.x.toFixed(4) + ', ' + SSS_LIGHT_DIR.y.toFixed(4) + ', ' + SSS_LIGHT_DIR.z.toFixed(4);
function applySSS(mat, sssColor, amount, exponent) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSSSColor = { value: new THREE.Color(sssColor) };
    shader.uniforms.uSSSAmount = { value: amount };
    shader.uniforms.uSSSExp = { value: exponent };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',
        '#include <common>\nuniform vec3 uSSSColor;\nuniform float uSSSAmount;\nuniform float uSSSExp;')
      .replace('#include <opaque_fragment>',
        '#include <opaque_fragment>\n{\n' +
        '  vec3 L = normalize((viewMatrix * vec4(' + SSS_LIGHT_STR + ', 0.0)).xyz);\n' +
        '  vec3 V = normalize(vViewPosition);\n' +
        '  vec3 N = normalize(vNormal);\n' +
        '  float ndl = dot(N, L);\n' +
        '  float mask = smoothstep(0.25, -0.35, ndl);\n' +
        '  float trans = pow(clamp(dot(V, normalize(-L + N * 0.45)), 0.0, 1.0), uSSSExp);\n' +
        '  gl_FragColor.rgb += uSSSColor * trans * uSSSAmount * mask;\n' +
        '}');
  };
  return mat;
}

/* volumetric light shaft material (additive cone) */
function makeShaftMaterial(color, intensity) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uPhase: { value: rand(0, 6.28) },
      uLen: { value: 1 },
    },
    vertexShader: [
      'uniform float uLen;',
      'varying vec3 vN;', 'varying vec3 vW;', 'varying float vT;',
      'void main() {',
      '  vN = normalize(normalMatrix * normal);',
      '  vec4 wp = modelMatrix * vec4(position, 1.0);',
      '  vW = wp.xyz;',
      '  vT = clamp(-position.y / uLen, 0.0, 1.0);',
      '  gl_Position = projectionMatrix * viewMatrix * wp;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor;', 'uniform float uIntensity;', 'uniform float uTime;', 'uniform float uPhase;',
      'varying vec3 vN;', 'varying vec3 vW;', 'varying float vT;',
      'void main() {',
      '  vec3 V = normalize(cameraPosition - vW);',
      '  float facing = abs(dot(normalize(vN), V));',
      '  float edge = pow(facing, 1.7);',
      '  float len = pow(1.0 - vT, 1.6);',
      '  float flick = 0.84 + 0.16 * (sin(uTime * 9.0 + uPhase) * 0.55 + sin(uTime * 23.0 + uPhase * 2.7) * 0.3 + 0.15 * sin(uTime * 47.0));',
      '  float a = edge * len * uIntensity * flick;',
      '  gl_FragColor = vec4(uColor * a, a);',
      '}',
    ].join('\n'),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/* stars */
(function () {
  const n = 420, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), e = rand(0.08, Math.PI / 2.2), r = 420;
    pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
    pos[i * 3 + 1] = Math.sin(e) * r;
    pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xbfd0e8, size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 });
  scene.add(new THREE.Points(g, m));
})();

/* moon disc + halo aligned with the key light direction */
const MOON_DIR = new THREE.Vector3(45, 70, 25).normalize();
function makeGlowTexture(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const st of stops) grad.addColorStop(st[0], st[1]);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeGlowTexture(128, [[0, 'rgba(214,226,255,0.8)'], [0.35, 'rgba(168,192,255,0.25)'], [1, 'rgba(160,180,230,0)']]),
  blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
}));
moonGlow.position.copy(MOON_DIR).multiplyScalar(430);
moonGlow.scale.set(95, 95, 1);
scene.add(moonGlow);
const moonDisc = new THREE.Sprite(new THREE.SpriteMaterial({
  map: makeGlowTexture(128, [[0, 'rgba(246,248,255,1)'], [0.5, 'rgba(226,234,255,0.95)'], [0.68, 'rgba(190,205,240,0.3)'], [1, 'rgba(160,180,230,0)']]),
  blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
}));
moonDisc.position.copy(MOON_DIR).multiplyScalar(430);
moonDisc.scale.set(24, 24, 1);
scene.add(moonDisc);

/* procedural equirect HDRI-style night sky: HDR half-float data, PMREM'd by the renderer */
(function buildSky() {
  const W = 1024, H = 512;
  const data = new Uint16Array(W * H * 4);
  const nz = noise2Factory(20261229);
  const f32 = new Float32Array(1), i32 = new Int32Array(f32.buffer);
  const toHalf = (v) => {
    f32[0] = v;
    const x = i32[0];
    const sign = (x >>> 16) & 0x8000;
    const exp = (x >>> 23) & 0xff;
    const mant = x & 0x7fffff;
    if (exp === 0) return sign;
    const he = exp - 127 + 15;
    if (he >= 0x1f) return sign | 0x7c00;
    if (he <= 0) {
      if (he < -10) return sign;
      const m = (mant | 0x800000) >>> (14 - he);
      return sign | (m & 0x3ff);
    }
    return sign | (he << 10) | (mant >>> 13);
  };
  const zen = [0.010, 0.014, 0.030];
  const hor = [0.030, 0.040, 0.062];
  const glowC = [0.13, 0.085, 0.05];
  const cloudC = [0.055, 0.06, 0.075];
  const mx = 0.518, my = 0.806, mz = 0.288;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const el = (v - 0.5) * Math.PI;
    const sinEl = Math.sin(el), cosEl = Math.cos(el);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const az = (u - 0.5) * Math.PI * 2;
      const dx = Math.cos(az) * cosEl, dy = sinEl, dz = Math.sin(az) * cosEl;
      let r, g, b;
      if (el <= 0) {
        const k = clamp(1 + el * 6, 0, 1);
        r = hor[0] * k; g = hor[1] * k; b = hor[2] * k;
      } else {
        const k = smooth01(clamp(el / 0.55, 0, 1));
        r = lerp(hor[0], zen[0], k); g = lerp(hor[1], zen[1], k); b = lerp(hor[2], zen[2], k);
      }
      const md = clamp(dx * mx + dy * my + dz * mz, 0, 1);
      const core = Math.pow(md, 90) * 0.5;
      const wide = Math.pow(md, 8) * 0.055;
      r += core * 0.78 + wide * 0.9;
      g += core * 0.84 + wide * 0.95;
      b += core + wide;
      const cAng = Math.cos(az), sAng = Math.sin(az);
      const cld = nz.fbm(cAng * 2.6 + 4.2, sAng * 2.6 + el * 4.5, 5);
      const cm = smooth01((cld - 0.06) * 2.0) * (el > 0 ? clamp(1 - el * 0.85, 0.12, 1) : 0);
      r = lerp(r, cloudC[0], cm * 0.55); g = lerp(g, cloudC[1], cm * 0.55); b = lerp(b, cloudC[2], cm * 0.55);
      const moonlit = Math.pow(md, 3) * 0.018;
      r += moonlit; g += moonlit * 1.05; b += moonlit * 1.2;
      if (el > 0.03) {
        const st = nz.noise(cAng * 34 + 7.3, sAng * 34 + el * 9.1);
        if (st > 0.56) {
          const br = (st - 0.56) * 2.8;
          r += br; g += br; b += br * 1.08;
        }
      }
      const band = el > 0 ? Math.exp(-el * 6.5) : 0;
      let glow = 0;
      for (const ga of [0.9, 2.4, 3.9, 5.5]) {
        const daz = Math.atan2(Math.sin(az - ga), Math.cos(az - ga));
        glow += Math.exp(-daz * daz * 3.2);
      }
      r += glowC[0] * glow * band; g += glowC[1] * glow * band; b += glowC[2] * glow * band;
      const i4 = (y * W + x) * 4;
      data[i4] = toHalf(r); data[i4 + 1] = toHalf(g); data[i4 + 2] = toHalf(b); data[i4 + 3] = toHalf(1);
    }
  }
  const skyTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.magFilter = THREE.LinearFilter;
  skyTex.minFilter = THREE.LinearFilter;
  skyTex.generateMipmaps = false;
  skyTex.needsUpdate = true;
  scene.background = skyTex;
  scene.environment = skyTex;
})();

/* planar reflection buffer (wet roads sample this) */
const ROAD_Y = 0.02;
const reflCam = new THREE.PerspectiveCamera();
const reflRT = new THREE.WebGLRenderTarget(1024, 576);
const reflMat4 = new THREE.Matrix4();
const mirrorM = new THREE.Matrix4();
function updateReflection() {
  mirrorM.makeScale(1, -1, 1);
  mirrorM.setPosition(0, 2 * ROAD_Y, 0);
  reflCam.matrixWorld.copy(mirrorM).multiply(camera.matrixWorld);
  reflCam.matrixWorldAutoUpdate = false;
  reflCam.matrixWorldInverse.copy(reflCam.matrixWorld).invert();
  reflCam.projectionMatrix.copy(camera.projectionMatrix);
  reflCam.projectionMatrixInverse.copy(reflCam.projectionMatrix).invert();
  reflMat4.set(0.5, 0, 0, 0.5,
               0, 0.5, 0, 0.5,
               0, 0, 0.5, 0.5,
               0, 0, 0, 1);
  reflMat4.multiply(reflCam.projectionMatrix);
  reflMat4.multiply(reflCam.matrixWorldInverse);
  for (const rm of roadMeshes) rm.visible = false;
  renderer.setRenderTarget(reflRT);
  const gl = renderer.getContext();
  gl.frontFace(gl.CW);
  renderer.render(scene, reflCam);
  gl.frontFace(gl.CCW);
  renderer.setRenderTarget(null);
  for (const rm of roadMeshes) rm.visible = true;
}

/* ---------------- canvas texture helpers ---------------- */
function canvasTexture(size, draw, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

/* ground: procedural cracked asphalt (tileable fbm) */
const groundNz = noise2Factory(90210);
const groundHt = (u, v) => tileFbm(groundNz, u, v, 8, 4) * 0.8 + tileFbm(groundNz, u, v, 64, 2) * 0.2;
const groundTex = pixelTexture(256, (u, v) => {
  const n = tileFbm(groundNz, u, v, 8, 4);
  const grain = tileFbm(groundNz, u, v, 64, 2);
  let r = 46 + n * 22 + grain * 10;
  let g = 48 + n * 22 + grain * 10;
  let b = 54 + n * 24 + grain * 11;
  const dirt = smooth01((tileFbm(groundNz, u + 0.31, v + 0.77, 3, 3) - 0.02) * 5.0);
  r = lerp(r, 62, dirt * 0.55); g = lerp(g, 50, dirt * 0.55); b = lerp(b, 34, dirt * 0.55);
  const crack = 1 - smooth01(Math.abs(tileFbm(groundNz, u, v, 6, 4)) * 14.0);
  r *= 1 - crack * 0.45; g *= 1 - crack * 0.45; b *= 1 - crack * 0.42;
  return [r, g, b];
});
groundTex.colorSpace = THREE.SRGBColorSpace;
groundTex.repeat.set(26, 26);
const groundNrm = heightToNormalTex(256, groundHt, 2.2);
const groundRough = pixelTexture(256, (u, v) => {
  const n = tileFbm(groundNz, u, v, 8, 3);
  const crack = 1 - smooth01(Math.abs(tileFbm(groundNz, u, v, 6, 4)) * 14.0);
  const val = clamp(200 + n * 40 + crack * 30, 0, 255);
  return [val, val, val];
});
const groundAO = pixelTexture(256, (u, v) => {
  const n = tileFbm(groundNz, u, v, 8, 3);
  const crack = 1 - smooth01(Math.abs(tileFbm(groundNz, u, v, 6, 4)) * 14.0);
  const val = clamp(235 + n * 30 - crack * 60, 0, 255);
  return [val, val, val];
});

function facadeTextures(baseColor) {
  const col = new THREE.Color(baseColor);
  const r0 = Math.floor(col.r * 255), g0 = Math.floor(col.g * 255), b0 = Math.floor(col.b * 255);
  const nz = noise2Factory(r0 * 7 + g0 * 3 + b0 + 11);
  const S = 256, CW = 6, CH = 6;
  const winR = new Float32Array(CW * CH), winG = new Float32Array(CW * CH), winB = new Float32Array(CW * CH);
  for (let i = 0; i < CW * CH; i++) {
    if (Math.random() < 0.42) {
      const warm = Math.random() < 0.75;
      const a = rand(0.55, 1);
      winR[i] = warm ? 1.0 * a : 0.62 * a;
      winG[i] = warm ? 0.7 * a : 0.78 * a;
      winB[i] = warm ? 0.36 * a : 1.0 * a;
    } else {
      winR[i] = 0.062; winG[i] = 0.075; winB[i] = 0.10;
    }
  }
  const map = pixelTexture(S, (u, v) => {
    const n = tileFbm(nz, u, v, 10, 4);
    const grime = tileFbm(nz, u + 0.17, v + 0.61, 4, 3);
    let r = r0 + n * 26 - 13, g = g0 + n * 26 - 13, b = b0 + n * 26 - 13;
    const gr = smooth01(grime);
    r *= 1 - gr * 0.35; g *= 1 - gr * 0.35; b *= 1 - gr * 0.32;
    const fx = u * CW, fy = v * CH;
    const ix = Math.floor(fx) % CW, iy = Math.floor(fy) % CH;
    const wx = fx - Math.floor(fx), wy = fy - Math.floor(fy);
    if (wx > 0.25 && wx < 0.75 && wy > 0.22 && wy < 0.67) {
      const k = iy * CW + ix;
      r = lerp(r, winR[k] * 255, 0.92); g = lerp(g, winG[k] * 255, 0.92); b = lerp(b, winB[k] * 255, 0.92);
    }
    return [r, g, b];
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const emi = pixelTexture(S, (u, v) => {
    const fx = u * CW, fy = v * CH;
    const ix = Math.floor(fx) % CW, iy = Math.floor(fy) % CH;
    const wx = fx - Math.floor(fx), wy = fy - Math.floor(fy);
    if (!(wx > 0.25 && wx < 0.75 && wy > 0.22 && wy < 0.67)) return [0, 0, 0];
    const k = iy * CW + ix;
    return [winR[k] * 255, winG[k] * 255, winB[k] * 255];
  });
  emi.colorSpace = THREE.SRGBColorSpace;
  const facadeHt = (u, v) => {
    const fx = u * CW, fy = v * CH;
    const wx = fx - Math.floor(fx), wy = fy - Math.floor(fy);
    let h = tileFbm(nz, u, v, 10, 3) * 0.5;
    if (wx > 0.25 && wx < 0.75 && wy > 0.22 && wy < 0.67) {
      const dx = Math.min(wx - 0.25, 0.75 - wx), dy = Math.min(wy - 0.22, 0.67 - wy);
      h -= smooth01(Math.min(dx, dy) * 14) * 0.6;
    }
    return h;
  };
  const nrm = heightToNormalTex(S, facadeHt, 1.6);
  const rough = pixelTexture(S, (u, v) => {
    const fx = u * CW, fy = v * CH;
    const wx = fx - Math.floor(fx), wy = fy - Math.floor(fy);
    const inWin = wx > 0.25 && wx < 0.75 && wy > 0.22 && wy < 0.67;
    const n = tileFbm(nz, u, v, 10, 3);
    const val = inWin ? 90 : clamp(215 + n * 30, 0, 255);
    return [val, val, val];
  });
  const ao = pixelTexture(S, (u, v) => {
    const fx = u * CW, fy = v * CH;
    const wx = fx - Math.floor(fx), wy = fy - Math.floor(fy);
    const dx = Math.min(wx - 0.25, 0.75 - wx), dy = Math.min(wy - 0.22, 0.67 - wy);
    const edge = (wx > 0.25 && wx < 0.75 && wy > 0.22 && wy < 0.67) ? smooth01(Math.min(dx, dy) * 12) : 1;
    const val = clamp(255 * (0.55 + 0.45 * edge), 0, 255);
    return [val, val, val];
  });
  return { map, emi, nrm, rough, ao };
}

const crateTex = canvasTexture(128, (g, s) => {
  g.fillStyle = '#6d5233'; g.fillRect(0, 0, s, s);
  g.strokeStyle = '#4a3620'; g.lineWidth = 6;
  g.strokeRect(4, 4, s - 8, s - 8);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(s, s); g.moveTo(s, 0); g.lineTo(0, s); g.stroke();
  for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(40,28,14,0.4)'; g.fillRect(rand(0, s), rand(0, s), 2, 2); }
});
const crateNz = noise2Factory(4441);
const crateHt = (u, v) => tileFbm(crateNz, u, v, 9, 4) * 0.7 + tileFbm(crateNz, u, v, 40, 2) * 0.3;
const crateNrm = heightToNormalTex(128, crateHt, 2.4);
const crateRough = pixelTexture(128, (u, v) => {
  const n = tileFbm(crateNz, u, v, 9, 3);
  const val = clamp(215 + n * 35, 0, 255);
  return [val, val, val];
});
const crateAO = pixelTexture(128, (u, v) => {
  const n = tileFbm(crateNz, u, v, 9, 3);
  const val = clamp(225 + n * 30, 0, 255);
  return [val, val, val];
});

const sandTex = canvasTexture(128, (g, s) => {
  g.fillStyle = '#8a7d55'; g.fillRect(0, 0, s, s);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
    const x = i * (s / 6) + (row % 2) * (s / 12), y = row * (s / 4);
    g.fillStyle = row % 2 ? '#7d7149' : '#93865c';
    g.beginPath(); g.ellipse(x + s / 12, y + s / 8, s / 13, s / 10, 0, 0, Math.PI * 2); g.fill();
  }
});
const sandNz = noise2Factory(7788);
const sandHt = (u, v) => tileFbm(sandNz, u, v, 12, 4) * 0.8;
const sandNrm = heightToNormalTex(128, sandHt, 2.8);
const sandRough = pixelTexture(128, (u, v) => {
  const n = tileFbm(sandNz, u, v, 12, 3);
  const val = clamp(225 + n * 30, 0, 255);
  return [val, val, val];
});

const decalTex = canvasTexture(64, (g, s) => {
  const grad = g.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(10,10,12,0.95)');
  grad.addColorStop(0.6, 'rgba(20,20,24,0.6)');
  grad.addColorStop(1, 'rgba(20,20,24,0)');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
});

const flashTex = canvasTexture(64, (g, s) => {
  const grad = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,240,200,1)');
  grad.addColorStop(0.35, 'rgba(255,170,70,0.9)');
  grad.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
});

/* ---------------- world ---------------- */
const lampLights = [];
const shaftMeshes = [];
const roadMeshes = [];
let waterMatRef = null;
const colliders = [];    // {minX,maxX,minZ,maxZ,top}
const worldMeshes = [];  // solid meshes for raycasts
const buildingData = []; // for minimap {x,z,w,d}
const pickupMeshes = [];

function addSolid(w, h, d, x, y, z, mat, opts) {
  opts = opts || {};
  const bg = new THREE.BoxGeometry(w, h, d);
  bg.setAttribute('uv1', bg.attributes.uv);
  const m = new THREE.Mesh(bg, mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = opts.noCast !== true;
  m.receiveShadow = true;
  scene.add(m);
  if (opts.solid !== false) {
    colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: y + h });
    worldMeshes.push(m);
  }
  return m;
}

(function buildWorld() {
  /* ground */
  const groundGeo = new THREE.PlaneGeometry(MAP + 40, MAP + 40);
  groundGeo.setAttribute('uv1', groundGeo.attributes.uv);
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({
      map: groundTex, normalMap: groundNrm, roughnessMap: groundRough, aoMap: groundAO,
      normalScale: new THREE.Vector2(0.85, 0.85), roughness: 1.0, metalness:0.02,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  /* roads */
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.95, metalness: 0.0 });
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uReflT = { value: reflRT.texture };
    shader.uniforms.uReflMat = { value: reflMat4 };
    shader.uniforms.uReflStr = { value: 0.6 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMat;\nvarying vec4 vReflCoord;\nvarying vec3 vWorldPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vReflCoord = uReflMat * modelMatrix * vec4(position, 1.0);\n  vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uReflT;\nuniform float uReflStr;\nvarying vec4 vReflCoord;\nvarying vec3 vWorldPos;\n' +
        'float _h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
        'float _vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);' +
        ' return mix(mix(_h21(i), _h21(i + vec2(1.0, 0.0)), f.x), mix(_h21(i + vec2(0.0, 1.0)), _h21(i + vec2(1.0, 1.0)), f.x), f.y); }')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  float wetMask = smoothstep(0.42, 0.72, _vn(vWorldPos.xz * 0.45));\n  roughnessFactor *= mix(1.0, 0.25, wetMask);')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' +
        '  vec2 ruv = vReflCoord.xy / max(vReflCoord.w, 0.001);\n' +
        '  ruv += (vec2(_vn(vWorldPos.xz * 3.0), _vn(vWorldPos.xz * 3.0 + 7.3)) - 0.5) * 0.012;\n' +
        '  vec3 reflCol = texture2D(uReflT, clamp(ruv, 0.0, 1.0)).rgb;\n' +
        '  float facing = clamp(dot(normalize(vViewPosition), normalize(vNormal)), 0.0, 1.0);\n' +
        '  float fres = pow(1.0 - facing, 4.0);\n' +
        '  float amt = wetMask * (0.2 + 0.8 * fres) * uReflStr;\n' +
        '  gl_FragColor.rgb *= mix(1.0, 0.6, wetMask);\n' +
        '  gl_FragColor.rgb = mix(gl_FragColor.rgb, reflCol * vec3(0.9, 0.95, 1.05), amt);');
  };
  const lineMat = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.8, metalness: 0.0 });
  for (const rot of [0, Math.PI / 2]) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(13, MAP), roadMat);
    road.rotation.x = -Math.PI / 2; road.rotation.z = rot;
    road.position.y = ROAD_Y; road.receiveShadow = true;
    roadMeshes.push(road);
    scene.add(road);
    for (let i = -HALF + 6; i < HALF; i += 8) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 3.4), lineMat);
      dash.rotation.x = -Math.PI / 2; dash.rotation.z = rot;
      dash.position.set(rot === 0 ? 0 : i, 0.03, rot === 0 ? i : 0);
      scene.add(dash);
    }
  }

  /* perimeter walls */
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x3d4148, roughness: 0.9, metalness: 0.05 });
  addSolid(MAP + 4, WALL_H, 2, 0, 0, -HALF - 1, wallMat);
  addSolid(MAP + 4, WALL_H, 2, 0, 0, HALF + 1, wallMat);
  addSolid(2, WALL_H, MAP + 4, -HALF - 1, 0, 0, wallMat);
  addSolid(2, WALL_H, MAP + 4, HALF + 1, 0, 0, wallMat);

  /* buildings */
  const BUILDINGS = [
    { x: -30, z: -30, w: 14, d: 10, h: 7 },
    { x: 28, z: -34, w: 12, d: 12, h: 9 },
    { x: -34, z: 26, w: 10, d: 14, h: 6 },
    { x: 30, z: 28, w: 16, d: 10, h: 8 },
    { x: 0, z: -48, w: 18, d: 8, h: 5 },
    { x: -10, z: 44, w: 9, d: 9, h: 6 },
    { x: 48, z: 2, w: 8, d: 16, h: 7 },
    { x: -48, z: -4, w: 8, d: 12, h: 5 },
    { x: 14, z: 12, w: 7, d: 7, h: 4 },
  ];
  const paraMat = new THREE.MeshStandardMaterial({ color: 0x383c42, roughness: 0.95, metalness: 0.05 });
  for (const b of BUILDINGS) {
    const tex = facadeTextures(pick([0x5a5f6a, 0x6a5f52, 0x4f5a52, 0x635a66]));
    tex.map.repeat.set(Math.max(1, Math.round(b.w / 5)), Math.max(1, Math.round(b.h / 4)));
    tex.emi.repeat.copy(tex.map.repeat);
    tex.nrm.repeat.copy(tex.map.repeat);
    tex.rough.repeat.copy(tex.map.repeat);
    tex.ao.repeat.copy(tex.map.repeat);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map, emissiveMap: tex.emi, emissive: 0xffffff, emissiveIntensity: 0.85,
      normalMap: tex.nrm, roughnessMap: tex.rough, aoMap: tex.ao,
      normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1.0, metalness: 0.05,
    });
    const m = addSolid(b.w, b.h, b.d, b.x, 0, b.z, mat);
    buildingData.push({ x: b.x, z: b.z, w: b.w, d: b.d, mesh: m });
    const py = b.h, ph = 0.55, pt = 0.22;
    addSolid(b.w + 0.24, ph, pt, b.x, py, b.z - b.d / 2 + pt / 2, paraMat, { solid: false });
    addSolid(b.w + 0.24, ph, pt, b.x, py, b.z + b.d / 2 - pt / 2, paraMat, { solid: false });
    addSolid(pt, ph, b.d + 0.24, b.x - b.w / 2 + pt / 2, py, b.z, paraMat, { solid: false });
    addSolid(pt, ph, b.d + 0.24, b.x + b.w / 2 - pt / 2, py, b.z, paraMat, { solid: false });
  }

  /* cover: crates, sandbags, walls, barricades */
  const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, normalMap: crateNrm, roughnessMap: crateRough, aoMap: crateAO, roughness: 1.0, metalness: 0.0 });
  const sandMat = new THREE.MeshStandardMaterial({ map: sandTex, normalMap: sandNrm, roughnessMap: sandRough, roughness: 1.0, metalness: 0.0 });
  const concMat = new THREE.MeshStandardMaterial({ color: 0x55595f, roughness: 0.95, metalness: 0.02 });
  const rustMat = new THREE.MeshStandardMaterial({ color: 0x7a4a30, roughness: 0.85, metalness: 0.25 });

  const CRATES = [
    [-12, -8], [-11.2, -8.6], [-11.6, -7.2], [16, -14], [17, -13.4],
    [-20, 14], [24, 18], [25, 17.2], [-6, 22], [8, -26], [9, -25.2],
    [-38, -12], [40, -20], [36, 34], [-30, 38], [4, 34], [-44, 20], [44, -34],
  ];
  const crateTrimMat = new THREE.MeshStandardMaterial({ color: 0x3a3226, roughness: 0.9, metalness: 0.15 });
  for (const [x, z] of CRATES) {
    addSolid(1.1, 1.0, 1.1, x, 0, z, crateMat);
    addSolid(1.16, 0.07, 1.16, x, 0.88, z, crateTrimMat, { solid: false });
    addSolid(1.16, 0.07, 1.16, x, 0.06, z, crateTrimMat, { solid: false });
  }
  /* stacked crate (jump practice) */
  addSolid(1.1, 1.0, 1.1, -12, 1.0, -8, crateMat);

  const SANDBAGS = [
    [0, -18, 3.4, 0], [0, 18, 3.4, 0], [-18, 2, 0, 3.4], [18, -4, 0, 3.4],
    [-26, -20, 3, 0], [26, 22, 3, 0], [10, 40, 0, 3], [-40, 32, 3, 0],
  ];
  const bagGeo = new THREE.CapsuleGeometry(0.13, 0.32, 4, 10);
  const bagGeoS = new THREE.CapsuleGeometry(0.11, 0.26, 4, 10);
  for (const [x, z, w, d] of SANDBAGS) {
    const W = w || 1, D = d || 1;
    addSolid(W, 0.8, D, x, 0, z, sandMat);
    const alongX = W >= D;
    const len = Math.max(W, D);
    const n = Math.max(2, Math.round(len / 0.55));
    for (let i = 0; i < n; i++) {
      const t = -len / 2 + (i + 0.5) * len / n + (i % 2 ? 0.08 : -0.08);
      const bag = new THREE.Mesh(bagGeo, sandMat);
      if (alongX) { bag.rotation.z = Math.PI / 2; bag.position.set(x + t, 0.82, z + (i % 2 ? 0.05 : -0.05)); }
      else { bag.rotation.x = Math.PI / 2; bag.position.set(x + (i % 2 ? 0.05 : -0.05), 0.82, z + t); }
      bag.castShadow = true;
      scene.add(bag);
    }
    for (const side of [-1, 1]) for (const fy of [0.3, 0.58]) {
      const off = (alongX ? D : W) / 2 - 0.02;
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + (i + 0.5) * len / n;
        const bag = new THREE.Mesh(bagGeoS, sandMat);
        if (alongX) { bag.rotation.z = Math.PI / 2; bag.position.set(x + t, fy, z + side * off); }
        else { bag.rotation.x = Math.PI / 2; bag.position.set(x + side * off, fy, z + t); }
        bag.castShadow = true;
        scene.add(bag);
      }
    }
  }

  const WALLS = [
    [-8, -30, 8, 0.6], [22, -8, 0.6, 7], [-24, 8, 0.6, 6], [38, 14, 6, 0.6],
    [-38, -34, 0.6, 6], [12, 30, 7, 0.6], [-16, 34, 0.6, 5], [46, -38, 5, 0.6],
  ];
  const capMat = new THREE.MeshStandardMaterial({ color: 0x4a4e54, roughness: 0.9, metalness: 0.05 });
  for (const [x, z, w, d] of WALLS) {
    addSolid(w, 2.4, d, x, 0, z, concMat);
    addSolid(w + 0.16, 0.14, d + 0.16, x, 2.4, z, capMat, { solid: false });
  }

  /* elevated platform with stairs (overlooks the plaza) */
  const platMat = new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.9, metalness: 0.05 });
  addSolid(9, 2.2, 9, -2, 0, 2, platMat);
  for (let i = 0; i < 4; i++) addSolid(3, 0.55, 1.1, -2, i * 0.55, 7.2 + i * 1.1, platMat);
  addSolid(9, 0.5, 0.4, -2, 2.2, -2.3, rustMat);   /* railing-ish lip */
  const railMat = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.85, metalness: 0.3 });
  for (let i = 0; i <= 4; i++) {
    const t = -4.4 + i * 2.2;
    addSolid(0.09, 0.95, 0.09, -2 + t, 2.2, -2.4, railMat, { solid: false });
    addSolid(0.09, 0.95, 0.09, -6.4, 2.2, -2.4 + i * 2.2, railMat, { solid: false });
    addSolid(0.09, 0.95, 0.09, 2.4, 2.2, -2.4 + i * 2.2, railMat, { solid: false });
  }
  addSolid(9.2, 0.08, 0.12, -2, 3.1, -2.4, railMat, { solid: false });
  addSolid(0.12, 0.08, 9.2, -6.4, 3.1, 2, railMat, { solid: false });
  addSolid(0.12, 0.08, 9.2, 2.4, 3.1, 2, railMat, { solid: false });

  /* wrecked truck for flavor + cover */
  const truckMat = new THREE.MeshStandardMaterial({ color: 0x3f4a3d, roughness: 0.8, metalness: 0.2 });
  addSolid(2.4, 1.6, 5.4, 34, 0, -12, truckMat);
  addSolid(2.2, 1.1, 1.8, 34, 0, -8.2, truckMat);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95, metalness: 0 });
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 14);
  for (const [wx, wz] of [[32.7, -13.8], [35.3, -13.8], [32.7, -8.6], [35.3, -8.6]]) {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.42, wz);
    wheel.castShadow = true;
    scene.add(wheel);
  }
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1a2530, roughness: 0.15, metalness: 0.6 });
  const windshield = box(1.9, 0.6, 0.08, glassMat, 34, 0.78, -7.32);
  windshield.rotation.x = -0.12;
  scene.add(windshield);
  addSolid(2.5, 0.12, 5.5, 34, 1.6, -12, truckMat, { solid: false });

  /* street lamps: light + volumetric shaft + glow */
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.6, metalness: 0.6 });
  const lampGlowTex = makeGlowTexture(64, [[0, 'rgba(255,214,150,0.9)'], [0.4, 'rgba(255,176,102,0.35)'], [1, 'rgba(255,150,60,0)']]);
  for (const [x, z] of [[-14, -14], [14, 14], [-14, 26], [26, -26]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 5.4, 12), poleMat);
    pole.position.set(x, 2.7, z); pole.castShadow = true;
    scene.add(pole);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.35, 12), poleMat);
    lampBase.position.set(x, 0.17, z); lampBase.castShadow = true;
    scene.add(lampBase);
    const lampCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12), poleMat);
    lampCollar.position.set(x, 4.95, z);
    scene.add(lampCollar);
    const lamp = new THREE.PointLight(0xffb066, 1.6, 26, 1.6);
    lamp.position.set(x, 5.2, z);
    lamp.userData.base = 1.6;
    scene.add(lamp);
    lampLights.push(lamp);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    bulb.position.set(x, 5.2, z);
    scene.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: lampGlowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    glow.position.set(x, 5.2, z);
    glow.scale.set(2.4, 2.4, 1);
    scene.add(glow);
    const shaftLen = 5.2;
    const shaft = new THREE.Mesh(new THREE.ConeGeometry(2.3, shaftLen, 20, 1, true), makeShaftMaterial(0xffb066, 0.16));
    shaft.material.uniforms.uLen.value = shaftLen * 0.5;
    shaft.position.set(x, 5.2 - shaftLen * 0.5, z);
    shaft.renderOrder = 5;
    scene.add(shaft);
    shaftMeshes.push(shaft);
  }

  /* flooded basin with planar-reflective water */
  const basinFloor = new THREE.Mesh(new THREE.CircleGeometry(5.6, 36),
    new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 1 }));
  basinFloor.rotation.x = -Math.PI / 2;
  basinFloor.position.set(-20, 0.015, 20);
  basinFloor.receiveShadow = true;
  scene.add(basinFloor);
  const basinRim = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.24, 10, 48), concMat);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.set(-20, 0.08, 20);
  basinRim.castShadow = true;
  basinRim.receiveShadow = true;
  scene.add(basinRim);
  const waterGeo = new THREE.CircleGeometry(5.2, 40);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x0a1420) },
      uSky: { value: new THREE.Color(0x2a3a55) },
      uMoonDir: { value: MOON_DIR },
      uCam: { value: new THREE.Vector3() },
    },
    vertexShader: 'varying vec3 vW;\nvoid main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }',
    fragmentShader: [
      'uniform float uTime;', 'uniform vec3 uDeep;', 'uniform vec3 uSky;', 'uniform vec3 uMoonDir;', 'uniform vec3 uCam;',
      'varying vec3 vW;',
      'float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);' +
      '  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }',
      'float H(vec2 p){ return vn(p * 1.4 + vec2(uTime * 0.25, uTime * 0.18)) * 0.6 + vn(p * 3.1 - vec2(uTime * 0.22, uTime * 0.31)) * 0.4; }',
      'void main(){',
      '  vec2 p = vW.xz;',
      '  float e = 0.06;',
      '  float hx = H(p + vec2(e, 0.0)) - H(p - vec2(e, 0.0));',
      '  float hz = H(p + vec2(0.0, e)) - H(p - vec2(0.0, e));',
      '  vec3 N = normalize(vec3(-hx * 7.0, 1.0, -hz * 7.0));',
      '  vec3 V = normalize(uCam - vW);',
      '  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);',
      '  vec3 L = normalize(uMoonDir);',
      '  vec3 R = reflect(-V, N);',
      '  float spec = pow(max(dot(R, L), 0.0), 90.0);',
      '  vec3 col = mix(uDeep, uSky, fres * 0.85 + 0.08);',
      '  col += vec3(0.75, 0.82, 1.0) * spec * 2.4;',
      '  gl_FragColor = vec4(col, 0.94);',
      '}',
    ].join('\n'),
    transparent: true,
  });
  waterMatRef = waterMat;
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.set(-20, 0.06, 20);
  water.renderOrder = 2;
  scene.add(water);
})();

/* spawn points around the district edge / alleys */
const SPAWN_POINTS = [];
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2 + rand(-0.15, 0.15);
  const r = rand(58, 70);
  SPAWN_POINTS.push({ x: Math.cos(a) * r, z: Math.sin(a) * r });
}
SPAWN_POINTS.push({ x: 0, z: -60 }, { x: 0, z: 60 }, { x: -60, z: 0 }, { x: 60, z: 0 });

/* ---------------- collision ---------------- */
function resolveXZ(pos, r, canStep) {
  for (let iter = 0; iter < 2; iter++) {
    let hit = false;
    for (const c of colliders) {
      if (canStep && pos.y >= c.top - STEP_UP) continue;
      const minX = c.minX - r, maxX = c.maxX + r, minZ = c.minZ - r, maxZ = c.maxZ + r;
      if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
        const dxl = pos.x - minX, dxr = maxX - pos.x, dzl = pos.z - minZ, dzr = maxZ - pos.z;
        const m = Math.min(dxl, dxr, dzl, dzr);
        if (m === dxl) pos.x = minX;
        else if (m === dxr) pos.x = maxX;
        else if (m === dzl) pos.z = minZ;
        else pos.z = maxZ;
        hit = true;
      }
    }
    if (!hit) break;
  }
  pos.x = clamp(pos.x, -HALF + 1.2, HALF - 1.2);
  pos.z = clamp(pos.z, -HALF + 1.2, HALF - 1.2);
}

function standHeight(pos, r) {
  let h = 0;
  for (const c of colliders) {
    if (c.top > pos.y + STEP_UP) continue;
    if (pos.x > c.minX - r && pos.x < c.maxX + r && pos.z > c.minZ - r && pos.z < c.maxZ + r) {
      if (c.top > h) h = c.top;
    }
  }
  return h;
}

const losRay = new THREE.Raycaster();
function checkLOS(from, to) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const dist = dir.length();
  if (dist < 0.001) return true;
  dir.normalize();
  losRay.set(from, dir);
  losRay.far = dist;
  const hits = losRay.intersectObjects(worldMeshes, false);
  return hits.length === 0;
}

/* ---------------- effects ---------------- */
function makeParticleSystem(max, blending, size, grav) {
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  for (let i = 0; i < max; i++) pos[i * 3 + 1] = -999;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size, vertexColors: true, transparent: true, opacity: 0.95,
    blending, depthWrite: false, sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  const vel = new Float32Array(max * 3);
  const life = new Float32Array(max);
  let cursor = 0;
  return {
    spawn(p, v, color, ttl) {
      const i = cursor; cursor = (cursor + 1) % max;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      vel[i * 3] = v.x; vel[i * 3 + 1] = v.y; vel[i * 3 + 2] = v.z;
      col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
      life[i] = ttl;
    },
    update(dt) {
      let alive = false;
      for (let i = 0; i < max; i++) {
        if (life[i] <= 0) continue;
        alive = true;
        life[i] -= dt;
        vel[i * 3 + 1] -= (grav === undefined ? 9 : grav) * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.02) { pos[i * 3 + 1] = 0.02; vel[i * 3 + 1] *= -0.3; }
        if (life[i] <= 0) pos[i * 3 + 1] = -999;
      }
      if (alive) {
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
      }
    },
  };
}
const sparks = makeParticleSystem(320, THREE.AdditiveBlending, 0.09);
const blood = makeParticleSystem(220, THREE.NormalBlending, 0.08);
const smoke = makeParticleSystem(140, THREE.NormalBlending, 0.22, -1.4);
const _smokeCol = new THREE.Color();
function spawnSmokeAt(x, y, z) {
  for (let i = 0; i < 2; i++) {
    _smokeCol.setRGB(rand(0.13, 0.2), rand(0.13, 0.2), rand(0.15, 0.22));
    smoke.spawn(new THREE.Vector3(x + rand(-0.15, 0.15), y + rand(0, 0.2), z + rand(-0.15, 0.15)),
      new THREE.Vector3(rand(-0.35, 0.35), rand(0.7, 1.5), rand(-0.35, 0.35)), _smokeCol, rand(1.0, 2.2));
  }
}

/* tracers */
const tracers = [];
const tracerGeo = new THREE.BufferGeometry();
function spawnTracer(from, to, color) {
  let t = tracers.find((x) => x.ttl <= 0);
  if (!t) {
    if (tracers.length > 48) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const mat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9 });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    scene.add(line);
    t = { line, ttl: 0 };
    tracers.push(t);
  }
  const p = t.line.geometry.attributes.position.array;
  p[0] = from.x; p[1] = from.y; p[2] = from.z;
  p[3] = to.x; p[4] = to.y; p[5] = to.z;
  t.line.geometry.attributes.position.needsUpdate = true;
  t.line.material.color.setHex(color);
  t.line.material.opacity = 0.9;
  t.ttl = 0.07;
}
function updateTracers(dt) {
  for (const t of tracers) {
    if (t.ttl <= 0) continue;
    t.ttl -= dt;
    t.line.material.opacity = Math.max(0, t.ttl / 0.07) * 0.9;
  }
}

/* decals */
const decals = [];
function spawnDecal(point, normal) {
  let d = decals.find((x) => x.ttl <= 0);
  if (!d) {
    if (decals.length > 36) return;
    const mat = new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), mat);
    scene.add(m);
    d = { mesh: m, ttl: 0 };
    decals.push(d);
  }
  d.mesh.position.copy(point).addScaledVector(normal, 0.015);
  d.mesh.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
  d.mesh.material.opacity = 0.9;
  d.ttl = 9;
}
function updateDecals(dt) {
  for (const d of decals) {
    if (d.ttl <= 0) continue;
    d.ttl -= dt;
    d.mesh.material.opacity = Math.min(0.9, d.ttl / 2);
  }
}

/* damage numbers */
const numCache = new Map();
function textSprite(text, color) {
  const key = text + color;
  let tex = numCache.get(key);
  if (!tex) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.font = 'bold 44px "Segoe UI", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 6;
    g.strokeText(text, 64, 32);
    g.fillStyle = color;
    g.fillText(text, 64, 32);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    numCache.set(key, tex);
  }
  return tex;
}
const dmgNums = [];
function spawnDamageNumber(pos, text, color) {
  let d = dmgNums.find((x) => x.ttl <= 0);
  if (!d) {
    if (dmgNums.length > 24) return;
    const mat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(1.1, 0.55, 1);
    scene.add(s);
    d = { sprite: s, ttl: 0 };
    dmgNums.push(d);
  }
  d.sprite.material.map = textSprite(text, color);
  d.sprite.material.needsUpdate = true;
  d.sprite.position.copy(pos).add(new THREE.Vector3(rand(-0.2, 0.2), rand(0, 0.3), rand(-0.2, 0.2)));
  d.ttl = 0.75;
}
function updateDamageNumbers(dt) {
  for (const d of dmgNums) {
    if (d.ttl <= 0) { d.sprite.visible = false; continue; }
    d.ttl -= dt;
    d.sprite.visible = true;
    d.sprite.position.y += dt * 1.4;
    d.sprite.material.opacity = clamp(d.ttl / 0.4, 0, 1);
  }
}

/* muzzle flash (shared) */
const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: flashTex, blending: THREE.AdditiveBlending, depthTest: false, transparent: true,
}));
flashSprite.visible = false;
scene.add(flashSprite);
const flashLight = new THREE.PointLight(0xffa542, 0, 14, 1.8);
scene.add(flashLight);
let flashTtl = 0;
function muzzleFlash(worldPos, scale) {
  flashSprite.position.copy(worldPos);
  flashSprite.scale.set(scale, scale, 1);
  flashSprite.material.rotation = rand(0, Math.PI);
  flashSprite.visible = true;
  flashLight.position.copy(worldPos);
  flashLight.intensity = 9;
  flashTtl = 0.05;
}
function updateFlash(dt) {
  if (flashTtl > 0) {
    flashTtl -= dt;
    flashLight.intensity = Math.max(0, flashTtl / 0.05) * 9;
    if (flashTtl <= 0) flashSprite.visible = false;
  }
}

/* screen shake */
let shake = 0;
function addShake(v) { shake = Math.min(shake + v, 1.2); }

/* ---------------- player ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 26),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: 0,
  health: 100, regenDelay: 0,
  grounded: true, crouch: false,
  weapon: 0, lastWeapon: 1,
  ammo: WEAPONS.map((w) => w.mag),
  reserve: WEAPONS.map((w) => w.reserve),
  reloading: 0, fireCd: 0, switchT: 0,
  ads: false, adsT: 0,
  recoilP: 0, recoilY: 0, bloom: 0,
  bobT: 0, moving: false, sprinting: false,
  armor: 0,
  shieldTtl: 0, shieldRaised: false, bashCd: 0,
  dead: false,
};

function eyeHeight() { return player.crouch ? EYE_CROUCH : EYE; }

function playerDamage(dmg, fromPos) {
  if (player.dead || state.mode !== 'play') return;
  if (player.shieldRaised && player.shieldTtl > 0 && fromPos) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const to = new THREE.Vector3(fromPos.x - player.pos.x, 0, fromPos.z - player.pos.z);
    if (to.lengthSq() > 0.0001) {
      to.normalize();
      if (to.dot(fwd) > 0.62) {
        const bp = new THREE.Vector3(player.pos.x + fwd.x * 0.8, player.pos.y + 1.4, player.pos.z + fwd.z * 0.8);
        sparks.spawn(bp, new THREE.Vector3(rand(-1, 1), rand(1, 3), rand(-1, 1)), new THREE.Color(0x9fc4e8), rand(0.1, 0.25));
        AudioSys.burst(2400, 2, 0.05, 0.2, 'bandpass');
        addShake(0.06);
        showHitmarker('hit');
        return;
      }
    }
  }
  if (player.armor > 0) {
    const absorbed = Math.min(player.armor, dmg);
    player.armor -= absorbed;
    dmg -= absorbed;
    addShake(0.08);
    if (dmg <= 0) { player.regenDelay = 3.5; return; }
  }
  player.health -= dmg;
  player.regenDelay = 3.5;
  dmgFlash = Math.min(1, dmgFlash + dmg / 45);
  addShake(0.25);
  AudioSys.hurt();
  if (fromPos) addDamageIndicator(fromPos);
  if (player.health <= 0) {
    player.health = 0;
    playerDie();
  }
}

/* ---------------- shield ---------------- */
let shieldMesh = null;
function ensureShieldMesh() {
  if (shieldMesh) return shieldMesh;
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x46525e, roughness: 0.45, metalness: 0.75, side: THREE.DoubleSide,
  });
  const arc = Math.PI * 0.58;
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.72, 14, 1, true, Math.PI - arc / 2, arc),
    plateMat);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a323c, roughness: 0.5, metalness: 0.7 }));
  boss.position.set(0, 0, -0.40);
  shieldMesh = new THREE.Group();
  shieldMesh.add(plate, boss);
  shieldMesh.position.set(-0.34, -0.16, -0.52);
  shieldMesh.rotation.y = 0.28;
  shieldMesh.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  camera.add(shieldMesh);
  shieldMesh.visible = false;
  return shieldMesh;
}

function updateShieldVisual() {
  if (shieldMesh) shieldMesh.visible = player.shieldRaised;
  viewmodels[player.weapon].visible = !player.shieldRaised;
}

function toggleShield() {
  if (player.shieldTtl <= 0 || player.dead) return;
  player.shieldRaised = !player.shieldRaised;
  if (player.shieldRaised) { player.ads = false; player.reloading = 0; }
  ensureShieldMesh();
  updateShieldVisual();
  AudioSys.click();
}

function shieldBash() {
  if (player.bashCd > 0) return;
  player.bashCd = 1.2;
  gunKick += 0.2;
  addShake(0.14);
  AudioSys.burst(650, 2, 0.09, 0.4, 'lowpass');
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const origin = new THREE.Vector3(player.pos.x, player.pos.y + 1.1, player.pos.z);
  let hitAny = false;
  for (const e of enemies) {
    if (e.state === 'dying') continue;
    const to = e.group.position.clone();
    to.y += 1;
    to.sub(origin);
    const d = to.length();
    if (d > 2.6) continue;
    to.normalize();
    if (to.dot(fwd) < 0.4) continue;
    damageEnemy(e, 40, false, e.group.position.clone().add(new THREE.Vector3(0, 1, 0)), to);
    e.group.position.addScaledVector(to, 1.25);
    e.stunT = 0.7;
    e.shotCd = Math.max(e.shotCd, 0.9);
    hitAny = true;
  }
  if (hitAny) showHitmarker('hit');
}

/* ---------------- weapons / viewmodel ---------------- */
const gunMetal = new THREE.MeshStandardMaterial({ color: 0x2c2f34, roughness: 0.35, metalness: 0.85 });
const gunAccent = new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.4, metalness: 0.8 });
const gunWood = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.75, metalness: 0.0 });

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

function cyl(r1, r2, h, mat, x, y, z, segs) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, segs || 12), mat);
  m.position.set(x, y, z);
  return m;
}

function buildViewmodel(kind) {
  const g = new THREE.Group();
  const zCyl = (m) => { m.rotation.x = Math.PI / 2; return m; };
  if (kind === 0) { /* carbine: receivers, barrel, handguard, curved mag, stock */
    g.add(box(0.05, 0.062, 0.36, gunMetal, 0, 0.005, -0.14));
    g.add(box(0.046, 0.075, 0.22, gunMetal, 0, -0.012, -0.02));
    g.add(zCyl(cyl(0.014, 0.014, 0.34, gunAccent, 0, 0.012, -0.48, 12)));
    g.add(zCyl(cyl(0.021, 0.021, 0.055, gunMetal, 0, 0.012, -0.66, 12)));
    g.add(box(0.048, 0.052, 0.24, gunMetal, 0, 0.002, -0.40));
    g.add(box(0.022, 0.014, 0.24, gunAccent, 0, 0.035, -0.40));
    g.add(box(0.01, 0.034, 0.01, gunAccent, 0, 0.05, -0.52));
    g.add(box(0.034, 0.028, 0.03, gunAccent, 0, 0.05, -0.05));
    const mag1 = box(0.042, 0.1, 0.075, gunAccent, 0, -0.095, -0.10);
    mag1.rotation.x = 0.18;
    const mag2 = box(0.042, 0.09, 0.07, gunAccent, 0, -0.175, -0.14);
    mag2.rotation.x = 0.45;
    g.add(mag1, mag2);
    const grip = box(0.036, 0.1, 0.052, gunMetal, 0, -0.085, 0.045);
    grip.rotation.x = 0.4;
    g.add(grip);
    g.add(zCyl(cyl(0.021, 0.021, 0.16, gunMetal, 0, 0.005, 0.14, 10)));
    g.add(box(0.042, 0.095, 0.15, gunWood, 0, -0.01, 0.23));
    g.add(box(0.008, 0.03, 0.09, gunAccent, 0.028, 0.01, -0.12));
  } else if (kind === 1) { /* shotgun: barrel, tube mag, pump, wood furniture */
    g.add(box(0.05, 0.075, 0.28, gunMetal, 0, 0, -0.10));
    g.add(zCyl(cyl(0.019, 0.019, 0.5, gunMetal, 0, 0.018, -0.46, 12)));
    g.add(zCyl(cyl(0.015, 0.015, 0.42, gunAccent, 0, -0.028, -0.42, 10)));
    g.add(zCyl(cyl(0.034, 0.034, 0.13, gunWood, 0, -0.028, -0.34, 12)));
    g.add(zCyl(cyl(0.037, 0.037, 0.02, gunAccent, 0, -0.028, -0.29, 12)));
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), gunAccent);
    bead.position.set(0, 0.048, -0.68);
    g.add(bead);
    const stock = box(0.046, 0.105, 0.24, gunWood, 0, -0.02, 0.12);
    stock.rotation.x = -0.06;
    g.add(stock);
    const grip = box(0.04, 0.09, 0.05, gunWood, 0, -0.075, 0.03);
    grip.rotation.x = 0.45;
    g.add(grip);
  } else { /* pistol: slide, serrations, frame, trigger guard */
    g.add(box(0.042, 0.056, 0.26, gunMetal, 0, 0.022, -0.07));
    g.add(box(0.046, 0.04, 0.012, gunAccent, 0, 0.022, 0.02));
    g.add(box(0.046, 0.04, 0.012, gunAccent, 0, 0.022, 0.045));
    g.add(zCyl(cyl(0.012, 0.012, 0.035, gunAccent, 0, 0.022, -0.215, 10)));
    g.add(box(0.04, 0.042, 0.2, gunAccent, 0, -0.018, -0.05));
    const grip = box(0.04, 0.12, 0.062, gunAccent, 0, -0.085, 0.035);
    grip.rotation.x = 0.32;
    g.add(grip);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.005, 6, 14), gunMetal);
    guard.rotation.y = Math.PI / 2;
    guard.position.set(0, -0.055, -0.055);
    g.add(guard);
    g.add(box(0.008, 0.03, 0.01, gunMetal, 0, -0.045, -0.05));
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, kind === 1 ? -0.8 : kind === 0 ? -0.72 : -0.28);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}

const HIP_POS = [
  new THREE.Vector3(0.28, -0.26, -0.55),
  new THREE.Vector3(0.28, -0.26, -0.55),
  new THREE.Vector3(0.26, -0.24, -0.5),
];
const viewmodels = [buildViewmodel(0), buildViewmodel(1), buildViewmodel(2)];
for (let i = 0; i < 3; i++) {
  viewmodels[i].position.copy(HIP_POS[i]);
  viewmodels[i].visible = i === 0;
  camera.add(viewmodels[i]);
}

function currentWeapon() { return WEAPONS[player.weapon]; }

function setWeapon(i, silent) {
  if (i === player.weapon || player.switchT > 0) return;
  player.lastWeapon = player.weapon;
  player.weapon = i;
  player.switchT = 0.45;
  player.reloading = 0;
  player.ads = false;
  for (let k = 0; k < 3; k++) viewmodels[k].visible = (k === i && !player.shieldRaised);
  if (!silent) AudioSys.swap();
  updateWeaponListUI();
}

function startReload() {
  const w = currentWeapon();
  if (player.reloading > 0 || player.ammo[player.weapon] >= w.mag || player.reserve[player.weapon] <= 0) return;
  player.reloading = w.reload;
  player.ads = false;
  AudioSys.reloadSound();
}

function finishReload() {
  const w = currentWeapon();
  const need = w.mag - player.ammo[player.weapon];
  const take = Math.min(need, player.reserve[player.weapon]);
  player.ammo[player.weapon] += take;
  if (player.reserve[player.weapon] < 900) player.reserve[player.weapon] -= take;
}

const shootRay = new THREE.Raycaster();
let shootTargets = [];
function rebuildShootTargets() {
  shootTargets = worldMeshes.slice();
  for (const e of enemies) {
    if (e.state === 'dying') continue;
    for (const m of e.meshes) shootTargets.push(m);
  }
}

function fireWeapon() {
  if (player.shieldRaised) { shieldBash(); return; }
  const w = currentWeapon();
  if (player.reloading > 0 || player.switchT > 0 || player.fireCd > 0) return;
  if (player.ammo[player.weapon] <= 0) {
    AudioSys.click();
    startReload();
    return;
  }
  player.ammo[player.weapon]--;
  player.fireCd = 60 / w.rpm;
  state.shots++;

  const camPos = new THREE.Vector3();
  camera.getWorldPosition(camPos);
  const baseDir = new THREE.Vector3();
  camera.getWorldDirection(baseDir);

  const moveSpread = player.moving ? (player.sprinting ? 0.02 : 0.011) : 0;
  const airSpread = player.grounded ? 0 : 0.03;
  const spread = (player.adsT > 0.5 ? lerp(w.spread, w.adsSpread, player.adsT) : w.spread)
    + moveSpread + airSpread + player.bloom;

  const muzzleWorld = new THREE.Vector3();
  viewmodels[player.weapon].userData.muzzle.getWorldPosition(muzzleWorld);

  /* radial spread: pellets scatter on a disc perpendicular to the aim */
  const rightV = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0)).normalize();
  const upV = new THREE.Vector3().crossVectors(rightV, baseDir).normalize();
  for (let p = 0; p < w.pellets; p++) {
    const dir = baseDir.clone();
    if (w.pellets > 1) {
      const ang = Math.random() * Math.PI * 2;
      const rad = spread * Math.sqrt(Math.random());
      dir.addScaledVector(rightV, Math.cos(ang) * rad);
      dir.addScaledVector(upV, Math.sin(ang) * rad);
    } else {
      dir.x += rand(-spread, spread);
      dir.y += rand(-spread, spread);
      dir.z += rand(-spread, spread);
    }
    dir.normalize();

    shootRay.set(camPos, dir);
    shootRay.far = 200;
    const hits = shootRay.intersectObjects(shootTargets, false);
    let end = camPos.clone().addScaledVector(dir, 120);
    if (hits.length > 0) {
      const h = hits[0];
      end = h.point;
      if (h.object.userData.enemy) {
        const enemy = h.object.userData.enemy;
        const isHead = !!h.object.userData.head;
        state.hits++;
        damageEnemy(enemy, w.dmg * (isHead ? 2.2 : 1), isHead, h.point, dir);
      } else {
        sparks.spawn(h.point, new THREE.Vector3(rand(-2, 2), rand(1, 4), rand(-2, 2)),
          new THREE.Color(0xffc266), rand(0.15, 0.4));
        spawnSmokeAt(h.point.x, h.point.y, h.point.z);
        if (h.face) spawnDecal(h.point, h.face.normal.clone().transformDirection(h.object.matrixWorld));
        AudioSys.burst(3200, 2, 0.03, 0.12, 'bandpass');
      }
    }
    spawnTracer(muzzleWorld, end, w.tracer);
  }

  /* recoil + feedback */
  const adsMul = player.adsT > 0.5 ? 0.65 : 1;
  player.recoilP += w.kickP * adsMul * rand(0.8, 1.2);
  player.recoilY += w.kickY * adsMul * rand(-1, 1);
  player.bloom = Math.min(player.bloom + 0.006, 0.05);
  gunKick += w.kickGun;
  addShake(w === WEAPONS[1] ? 0.22 : 0.09);
  muzzleFlash(muzzleWorld, rand(0.5, 0.75));
  AudioSys.shot(w, 1);

  if (player.ammo[player.weapon] === 0) startReload();
}

let gunKick = 0;

/* ---------------- enemies ---------------- */
const enemies = [];

function buildSoldier(tint) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.95, metalness: 0 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.85, metalness: 0.1 });
  const gear = new THREE.MeshStandardMaterial({ color: 0x2a2d26, roughness: 0.9, metalness: 0.05 });
  const skin = applySSS(new THREE.MeshStandardMaterial({ color: 0xc9a184, roughness: 0.55, metalness: 0 }), 0xd4553a, 0.5, 2.5);

  /* torso: broad chest capsule with plate carrier and pack */
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.3, 6, 14), cloth);
  torso.scale.set(1.12, 1, 0.72);
  torso.position.set(0, 1.12, 0);
  const vest = box(0.4, 0.44, 0.1, gear, 0, 1.16, 0.13);
  const pack = box(0.34, 0.4, 0.14, gear, 0, 1.14, -0.17);

  /* neck, head, helmet with brim */
  const neck = cyl(0.07, 0.08, 0.12, skin, 0, 1.52, 0, 10);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), skin);
  head.position.set(0, 1.66, 0);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dark);
  helmet.position.set(0, 1.7, 0);
  const brim = cyl(0.205, 0.215, 0.03, dark, 0, 1.7, 0, 16);

  /* limbs: capsules; boots and hands ride the joints */
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.56, 4, 10), dark);
  legL.position.set(-0.14, 0.38, 0);
  const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.56, 4, 10), dark);
  legR.position.set(0.14, 0.38, 0);
  const bootL = box(0.11, 0.09, 0.21, dark, 0, -0.33, 0.05);
  const bootR = box(0.11, 0.09, 0.21, dark, 0, -0.33, 0.05);
  legL.add(bootL); legR.add(bootR);
  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 10), cloth);
  armL.position.set(-0.34, 1.2, 0.1);
  armL.rotation.x = -0.9;
  const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 10), cloth);
  armR.position.set(0.34, 1.2, 0.1);
  armR.rotation.x = -0.9;
  const handL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), skin);
  handL.position.set(0, -0.27, 0);
  armL.add(handL);
  const handR = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), skin);
  handR.position.set(0, -0.27, 0);
  armR.add(handR);

  /* carried rifle: receiver + barrel */
  const rifleBody = box(0.06, 0.08, 0.4, gunMetal, 0, 0, 0.05);
  const rifleBarrel = cyl(0.015, 0.015, 0.3, gunAccent, 0, 0.012, -0.25, 10);
  rifleBarrel.rotation.x = Math.PI / 2;
  const rifle = new THREE.Group();
  rifle.add(rifleBody, rifleBarrel);
  rifle.position.set(0.12, 1.28, 0.3);

  g.add(torso, vest, pack, neck, head, helmet, brim, legL, legR, armL, armR, rifle);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  const meshes = [torso, vest, pack, neck, head, helmet, brim, legL, legR,
    armL, armR, bootL, bootR, handL, handR, rifleBody, rifleBarrel];
  return { group: g, torso, head, helmet, brim, legL, legR, meshes };
}

function spawnEnemy() {
  let pt = null;
  for (let tries = 0; tries < 8; tries++) {
    const c = pick(SPAWN_POINTS);
    const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
    if (d > 20) { pt = c; break; }
  }
  if (!pt) pt = pick(SPAWN_POINTS);

  const parts = buildSoldier(pick(ENEMY_TINTS));
  parts.group.position.set(pt.x + rand(-2, 2), 0, pt.z + rand(-2, 2));
  scene.add(parts.group);

  const e = {
    group: parts.group,
    meshes: parts.meshes,
    torso: parts.torso, headMesh: parts.head,
    legL: parts.legL, legR: parts.legR,
    name: pick(ENEMY_NAMES),
    hp: 100,
    state: 'advance',
    hasLOS: false, losT: rand(0, 0.25), lostT: 0,
    speed: clamp(2.8 + state.wave * 0.12, 2.8, 4.6),
    range: rand(13, 24),
    strafeDir: Math.random() < 0.5 ? 1 : -1,
    strafeT: rand(1, 2.5),
    shotCd: rand(0.4, 1.2),
    burstLeft: 0,
    stunT: 0,
    walkT: rand(0, 6),
    flashT: 0,
    dying: false, dieT: 0, fallDir: Math.random() < 0.5 ? 1 : -1,
  };
  for (const m of e.meshes) {
    m.userData.enemy = e;
    m.userData.head = (m === e.headMesh || m === parts.helmet || m === parts.brim);
  }
  e.torso.material = e.torso.material.clone();
  enemies.push(e);
  rebuildShootTargets();
}

function removeEnemy(e) {
  scene.remove(e.group);
  const i = enemies.indexOf(e);
  if (i >= 0) enemies.splice(i, 1);
  rebuildShootTargets();
}

function damageEnemy(e, dmg, isHead, point, dir) {
  if (e.state === 'dying') return;
  e.hp -= dmg;
  e.flashT = 0.12;
  blood.spawn(point, new THREE.Vector3(rand(-1.5, 1.5), rand(1, 3), rand(-1.5, 1.5)),
    new THREE.Color(0xa21224), rand(0.25, 0.55));
  spawnDamageNumber(point, String(Math.round(dmg)), isHead ? '#ffd23c' : '#ffffff');

  if (e.hp <= 0) {
    killEnemy(e, isHead, dir);
  } else {
    showHitmarker(isHead ? 'head' : 'hit');
    if (isHead) AudioSys.headshot(); else AudioSys.hitmarker();
  }
}

function killEnemy(e, isHead, dir) {
  e.state = 'dying';
  e.dieT = 0;
  state.kills++;
  const base = 100, hsBonus = isHead ? 50 : 0;
  state.score += base + hsBonus;
  if (isHead) state.headshots++;
  killFeed(e.name, isHead);
  spawnDamageNumber(e.group.position.clone().add(new THREE.Vector3(0, 1.9, 0)), '+' + (base + hsBonus), '#ff9a3c');
  if (isHead) AudioSys.headshot(); else AudioSys.killConfirm();
  showHitmarker('kill');
  maybeDropPickup(e.group.position);
  rebuildShootTargets();
}

function enemyShoot(e, dist) {
  const from = e.group.position.clone().add(new THREE.Vector3(0, 1.35, 0));
  const target = new THREE.Vector3(player.pos.x, player.pos.y + eyeHeight() * 0.9, player.pos.z);
  const dir = new THREE.Vector3().subVectors(target, from).normalize();
  dir.x += rand(-0.03, 0.03); dir.y += rand(-0.03, 0.03); dir.z += rand(-0.03, 0.03);
  dir.normalize();

  let acc = clamp(0.72 - dist * 0.008, 0.22, 0.72);
  if (player.moving) acc *= 0.8;
  if (player.crouch) acc *= 0.9;
  acc += state.wave * 0.008;

  const hit = Math.random() < acc;
  const end = hit
    ? target.clone()
    : from.clone().addScaledVector(dir, dist + rand(1, 4));
  spawnTracer(from, end, 0xff8a5e);
  muzzleFlash(from, 0.3);
  AudioSys.enemyShot(dist);
  if (hit) playerDamage(randInt(7, 12), e.group.position);
}

function updateEnemy(e, dt) {
  if (e.state === 'dying') {
    e.dieT += dt;
    const t = Math.min(e.dieT / 0.45, 1);
    e.group.rotation.x = (-Math.PI / 2) * t * e.fallDir;
    if (e.dieT > 2.4) e.group.position.y = -(e.dieT - 2.4) * 0.7;
    if (e.dieT > 3.4) removeEnemy(e);
    return;
  }

  if (e.stunT > 0) {
    e.stunT -= dt;
    return;
  }

  if (e.flashT > 0) {
    e.flashT -= dt;
    e.torso.material.emissive.setHex(e.flashT > 0 ? 0x771111 : 0x000000);
  }

  const px = player.pos.x, pz = player.pos.z;
  const dx = px - e.group.position.x, dz = pz - e.group.position.z;
  const dist = Math.hypot(dx, dz);

  e.losT -= dt;
  if (e.losT <= 0) {
    e.losT = 0.25;
    const from = e.group.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const to = new THREE.Vector3(px, player.pos.y + eyeHeight() * 0.85, pz);
    e.hasLOS = dist < 75 && checkLOS(from, to);
    if (e.hasLOS && player.crouch && dist > 26 && Math.random() < 0.5) e.hasLOS = false;
  }

  if (e.hasLOS && dist < e.range) {
    if (e.state !== 'fight') { e.state = 'fight'; e.lostT = 0; }
  } else if (e.state === 'fight') {
    e.lostT += dt;
    if (e.lostT > 2.5) { e.state = 'advance'; e.lostT = 0; }
  }

  let moveX = 0, moveZ = 0;
  let speed = e.speed;

  if (e.state === 'advance') {
    let dirX = dx / (dist || 1), dirZ = dz / (dist || 1);
    /* steering: probe forward and both sides */
    const probe = (ang) => {
      const rx = dirX * Math.cos(ang) - dirZ * Math.sin(ang);
      const rz = dirX * Math.sin(ang) + dirZ * Math.cos(ang);
      losRay.set(e.group.position.clone().add(new THREE.Vector3(0, 0.6, 0)),
        new THREE.Vector3(rx, 0, rz));
      losRay.far = 2.4;
      return losRay.intersectObjects(worldMeshes, false).length === 0;
    };
    if (!probe(0)) {
      const left = probe(0.7), right = probe(-0.7);
      const rot = (a) => {
        const c = Math.cos(a), s = Math.sin(a);
        const nx = dirX * c - dirZ * s;
        const nz = dirX * s + dirZ * c;
        dirX = nx; dirZ = nz;
      };
      if (left && !right) rot(0.7);
      else if (right && !left) rot(-0.7);
      else rot(1.4);
    }
    moveX = dirX; moveZ = dirZ;
    speed *= 1.0;
  } else {
    /* fight: strafe and hold a rough distance */
    e.strafeT -= dt;
    if (e.strafeT <= 0) { e.strafeT = rand(1.2, 2.6); e.strafeDir *= -1; }
    const nx = -dz / (dist || 1), nz = dx / (dist || 1);
    moveX = nx * e.strafeDir; moveZ = nz * e.strafeDir;
    const want = e.range * 0.65;
    if (dist > want + 2) { moveX += dx / dist * 0.6; moveZ += dz / dist * 0.6; }
    else if (dist < want - 2) { moveX -= dx / dist * 0.7; moveZ -= dz / dist * 0.7; }
    speed *= 0.75;

    /* shooting */
    e.shotCd -= dt;
    if (e.hasLOS && dist < e.range * 1.5 && e.shotCd <= 0) {
      if (e.burstLeft <= 0) e.burstLeft = randInt(3, 6);
      enemyShoot(e, dist);
      e.burstLeft--;
      e.shotCd = e.burstLeft > 0 ? 0.13 : rand(0.8, 1.7);
    }
  }

  /* separation from other enemies */
  for (const o of enemies) {
    if (o === e || o.state === 'dying') continue;
    const sx = e.group.position.x - o.group.position.x;
    const sz = e.group.position.z - o.group.position.z;
    const d2 = sx * sx + sz * sz;
    if (d2 < 1.2 && d2 > 0.0001) {
      const d = Math.sqrt(d2);
      moveX += (sx / d) * 0.6; moveZ += (sz / d) * 0.6;
    }
  }

  const ml = Math.hypot(moveX, moveZ);
  if (ml > 0.01) {
    e.group.position.x += (moveX / ml) * speed * dt;
    e.group.position.z += (moveZ / ml) * speed * dt;
    resolveXZ(e.group.position, 0.4, false);
    e.walkT += dt * speed * 2.2;
    const swing = Math.sin(e.walkT * 3) * 0.55;
    e.legL.rotation.x = swing;
    e.legR.rotation.x = -swing;
  } else {
    e.legL.rotation.x = 0; e.legR.rotation.x = 0;
  }

  /* face the player */
  const targetYaw = Math.atan2(dx, dz);
  let dy = targetYaw - e.group.rotation.y;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  e.group.rotation.y += dy * Math.min(1, dt * 6);
}

/* ---------------- pickups ---------------- */
const pickups = [];
function maybeDropPickup(pos) {
  const r = Math.random();
  if (r > 0.40) return;
  const kind = r < 0.14 ? 'med' : r < 0.23 ? 'armor' : r < 0.32 ? 'shield' : 'ammo';
  let m;
  if (kind === 'med' || kind === 'ammo') {
    const isMed = kind === 'med';
    const mat = new THREE.MeshStandardMaterial({
      color: isMed ? 0x2e7d4f : 0x8a6d2f,
      emissive: isMed ? 0x1d5c38 : 0x5c4718, emissiveIntensity: 0.7,
      roughness: 0.5, metalness: 0.3,
    });
    m = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.42), mat);
    if (isMed) {
      const crossMat = new THREE.MeshStandardMaterial({ color: 0xe8f0e8, emissive: 0x9fb8a0, emissiveIntensity: 0.5, roughness: 0.6 });
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.08), crossMat);
      c1.position.set(0, 0.16, 0);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.26), crossMat);
      c2.position.set(0, 0.16, 0);
      m.add(c1, c2);
    } else {
      const lidMat = new THREE.MeshStandardMaterial({ color: 0x6a5526, roughness: 0.6, metalness: 0.4 });
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.44), lidMat);
      lid.position.set(0, 0.15, 0);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.1), lidMat);
      m.add(lid, band);
    }
  } else if (kind === 'armor') {
    m = new THREE.Group();
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x3a5f7a, emissive: 0x16324a, emissiveIntensity: 0.8, roughness: 0.45, metalness: 0.5 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.08), plateMat);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x7ab8e8, emissive: 0x3a6a8a, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.6 }));
    m.add(plate, core);
  } else { /* shield pickup */
    m = new THREE.Group();
    const arc = Math.PI * 0.6;
    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.4, 12, 1, true, Math.PI - arc / 2, arc),
      new THREE.MeshStandardMaterial({ color: 0x46525e, emissive: 0x1a2530, emissiveIntensity: 0.7, roughness: 0.45, metalness: 0.7, side: THREE.DoubleSide }));
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x9fc4e8, emissive: 0x4a7a9a, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.6 }));
    boss.position.set(0, 0, -0.25);
    m.add(plate, boss);
  }
  m.position.set(pos.x, 0.5, pos.z);
  m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(m);
  pickups.push({ mesh: m, kind, ttl: 22 });
}

function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.ttl -= dt;
    p.mesh.rotation.y += dt * 2;
    p.mesh.position.y = 0.5 + Math.sin(state.time * 3 + i) * 0.12;
    const d = Math.hypot(p.mesh.position.x - player.pos.x, p.mesh.position.z - player.pos.z);
    if (d < 1.5 && !player.dead) {
      if (p.kind === 'med') {
        player.health = clamp(player.health + 40, 0, 100);
        spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2, 0)), '+40', '#6fdc8c');
      } else if (p.kind === 'armor') {
        player.armor = Math.min(100, player.armor + 50);
        spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2, 0)), '+50 ARMOR', '#7ab8e8');
      } else if (p.kind === 'shield') {
        player.shieldTtl = Math.min(player.shieldTtl + 30, 60);
        spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2, 0)), 'SHIELD 30s', '#9fc4e8');
      } else {
        for (let k = 0; k < 3; k++) {
          player.reserve[k] = Math.min(player.reserve[k] + WEAPONS[k].mag, 999);
        }
        spawnDamageNumber(player.pos.clone().add(new THREE.Vector3(0, 2, 0)), 'AMMO', '#ffd27a');
      }
      AudioSys.pickup();
      scene.remove(p.mesh);
      pickups.splice(i, 1);
      continue;
    }
    if (p.ttl <= 0) { scene.remove(p.mesh); pickups.splice(i, 1); }
  }
}

/* ---------------- game state ---------------- */
const state = {
  mode: 'menu',
  score: 0, kills: 0, headshots: 0,
  wave: 1, waveTimer: 0,
  spawnCd: 0,
  shots: 0, hits: 0,
  time: 0,
};

let dmgFlash = 0;
const damageIndicators = [];

function addDamageIndicator(fromPos) {
  const el = document.createElement('i');
  $('dmgind').appendChild(el);
  damageIndicators.push({ el, pos: fromPos.clone(), ttl: 1.6 });
}

function updateDamageIndicators(dt) {
  for (let i = damageIndicators.length - 1; i >= 0; i--) {
    const d = damageIndicators[i];
    d.ttl -= dt;
    if (d.ttl <= 0) { d.el.remove(); damageIndicators.splice(i, 1); continue; }
    const ang = Math.atan2(d.pos.x - player.pos.x, d.pos.z - player.pos.z);
    const rel = ang - player.yaw + Math.PI;
    d.el.style.transform = 'rotate(' + (-rel * 180 / Math.PI + 180) + 'deg)';
    d.el.style.opacity = clamp(d.ttl, 0, 1);
  }
}

function killFeed(name, headshot) {
  const feed = $('killfeed');
  const div = document.createElement('div');
  div.innerHTML = 'YOU <b>&#9656;</b> ' + name + (headshot ? ' <span class="hs">[HS]</span>' : '');
  feed.prepend(div);
  while (feed.children.length > 5) feed.lastChild.remove();
  setTimeout(() => { if (div.parentNode) div.remove(); }, 4200);
}

function showBanner(wave) {
  $('wavetext').textContent = 'WAVE ' + wave;
  $('wavesub').textContent = wave % 5 === 0 ? 'HEAVY RESISTANCE INBOUND' : 'HOSTILES INBOUND';
  const b = $('waveBanner');
  b.classList.add('show');
  AudioSys.waveHorn();
  clearTimeout(showBanner._t);
  showBanner._t = setTimeout(() => b.classList.remove('show'), 2600);
}

function showHitmarker(kind) {
  const hm = $('hitmarker');
  hm.className = kind === 'kill' ? 'kill' : kind === 'head' ? 'head' : '';
  hm.style.opacity = 1;
  clearTimeout(showHitmarker._t);
  showHitmarker._t = setTimeout(() => { hm.style.opacity = 0; }, 130);
}

function targetAlive() { return Math.min(3 + state.wave * 2, 15); }

function updateWaves(dt) {
  state.waveTimer += dt;
  if (state.waveTimer >= 25) {
    state.waveTimer = 0;
    state.wave++;
    state.score += 100 * state.wave;
    showBanner(state.wave);
  }
  state.spawnCd -= dt;
  const alive = enemies.filter((e) => e.state !== 'dying').length;
  if (alive < targetAlive() && state.spawnCd <= 0) {
    spawnEnemy();
    state.spawnCd = Math.max(2.6 - state.wave * 0.18, 0.85);
  }
}

function playerDie() {
  player.dead = true;
  state.mode = 'dead';
  AudioSys.death();
  addShake(0.8);
  if (document.exitPointerLock) document.exitPointerLock();
  const acc = state.shots > 0 ? Math.round(100 * state.hits / state.shots) : 0;
  const mins = Math.floor(state.time / 60), secs = Math.floor(state.time % 60);
  $('dscore').textContent = state.score;
  $('dkills').textContent = state.kills;
  $('dhs').textContent = state.headshots;
  $('dwave').textContent = state.wave;
  $('dacc').textContent = acc + '%';
  $('dtime').textContent = mins + ':' + String(secs).padStart(2, '0');
  const best = parseInt(localStorage.getItem('blacktide_best') || '0', 10);
  if (state.score > best) localStorage.setItem('blacktide_best', String(state.score));
  setTimeout(() => {
    if (!player.dead) return;
    state.mode = 'dead';
    $('dead').classList.remove('hidden');
    $('hud').classList.add('hidden');
  }, 900);
}

function resetGame() {
  for (const e of enemies.slice()) removeEnemy(e);
  for (const p of pickups) scene.remove(p.mesh);
  pickups.length = 0;
  for (const d of damageIndicators) d.el.remove();
  damageIndicators.length = 0;
  $('killfeed').innerHTML = '';

  state.score = 0; state.kills = 0; state.headshots = 0;
  state.wave = 1; state.waveTimer = 0; state.spawnCd = 0.5;
  state.shots = 0; state.hits = 0; state.time = 0;

  player.pos.set(0, 0, 26);
  player.vel.set(0, 0, 0);
  player.yaw = 0; player.pitch = 0;
  player.health = 100; player.regenDelay = 0;
  player.armor = 0;
  player.shieldTtl = 0; player.shieldRaised = false; player.bashCd = 0;
  if (shieldMesh) shieldMesh.visible = false;
  player.dead = false; player.crouch = false;
  player.weapon = 0; player.lastWeapon = 1;
  player.ammo = WEAPONS.map((w) => w.mag);
  player.reserve = WEAPONS.map((w) => w.reserve);
  player.reloading = 0; player.fireCd = 0; player.switchT = 0;
  player.ads = false; player.adsT = 0;
  player.recoilP = 0; player.recoilY = 0; player.bloom = 0;
  dmgFlash = 0; shake = 0;

  for (let k = 0; k < 3; k++) viewmodels[k].visible = k === 0;
  updateWeaponListUI();
  for (let i = 0; i < 4; i++) spawnEnemy();
  showBanner(1);
}

/* ---------------- input ---------------- */
const keys = {};
let triggerHeld = false, triggerPressed = false, rmbHeld = false;

document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') e.preventDefault();
  if (state.mode !== 'play') return;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'Digit1') setWeapon(0);
  if (e.code === 'Digit2') setWeapon(1);
  if (e.code === 'Digit3') setWeapon(2);
  if (e.code === 'KeyQ') setWeapon(player.lastWeapon);
  if (e.code === 'KeyC') player.crouch = !player.crouch;
  if (e.code === 'KeyG') toggleShield();
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });

document.addEventListener('mousedown', (e) => {
  if (state.mode !== 'play') return;
  if (e.button === 0) { triggerHeld = true; triggerPressed = true; }
  if (e.button === 2) rmbHeld = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) triggerHeld = false;
  if (e.button === 2) rmbHeld = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('wheel', (e) => {
  if (state.mode !== 'play') return;
  const dir = e.deltaY > 0 ? 1 : -1;
  setWeapon((player.weapon + dir + 3) % 3);
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  const sens = 0.0023 * (player.adsT > 0.5 ? 0.6 : 1);
  player.yaw -= e.movementX * sens;
  player.pitch -= e.movementY * sens;
  player.pitch = clamp(player.pitch, -1.5, 1.5);
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  if (!locked && state.mode === 'play') {
    state.mode = 'paused';
    $('pause').classList.remove('hidden');
    $('hud').classList.add('hidden');
  } else if (locked && state.mode === 'paused') {
    state.mode = 'play';
    $('pause').classList.add('hidden');
    $('hud').classList.remove('hidden');
  }
});

/* ---------------- flow ---------------- */
function deploy() {
  AudioSys.init();
  resetGame();
  state.mode = 'play';
  $('menu').classList.add('hidden');
  $('dead').classList.add('hidden');
  $('pause').classList.add('hidden');
  $('hud').classList.remove('hidden');
  renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock();
}

$('deploy').addEventListener('click', deploy);
$('redeploy').addEventListener('click', deploy);
$('resume').addEventListener('click', () => {
  renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock();
});
$('quit').addEventListener('click', () => {
  state.mode = 'menu';
  $('pause').classList.add('hidden');
  $('menu').classList.remove('hidden');
  updateBestLine();
});

function updateBestLine() {
  const best = parseInt(localStorage.getItem('blacktide_best') || '0', 10);
  $('bestline').textContent = best > 0 ? 'BEST SCORE: ' + best : '';
}
updateBestLine();

/* ---------------- HUD ---------------- */
function updateWeaponListUI() {
  const wl = $('weaponlist');
  wl.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const div = document.createElement('div');
    div.textContent = (i + 1) + '  ' + WEAPONS[i].name;
    if (i === player.weapon) div.className = 'cur';
    wl.appendChild(div);
  }
  $('wname').textContent = WEAPONS[player.weapon].name;
}
updateWeaponListUI();

const mmCtx = $('mmc').getContext('2d');
function drawMinimap() {
  const c = mmCtx, S = 150, cx = S / 2, cy = S / 2;
  const k = S / 96;
  const cosY = Math.cos(player.yaw), sinY = Math.sin(player.yaw);
  const toMap = (dx, dz) => {
    const sx = dx * cosY - dz * sinY;
    const sy = -(dx * sinY + dz * cosY);
    return [cx + sx * k, cy + sy * k];
  };

  c.clearRect(0, 0, S, S);
  c.fillStyle = 'rgba(10,14,20,0.72)';
  c.fillRect(0, 0, S, S);

  /* buildings */
  c.strokeStyle = 'rgba(160,175,195,0.5)';
  c.fillStyle = 'rgba(90,100,116,0.45)';
  for (const b of buildingData) {
    const hw = b.w / 2, hd = b.d / 2;
    const corners = [
      toMap(b.x - hw - player.pos.x, b.z - hd - player.pos.z),
      toMap(b.x + hw - player.pos.x, b.z - hd - player.pos.z),
      toMap(b.x + hw - player.pos.x, b.z + hd - player.pos.z),
      toMap(b.x - hw - player.pos.x, b.z + hd - player.pos.z),
    ];
    c.beginPath();
    c.moveTo(corners[0][0], corners[0][1]);
    for (let i = 1; i < 4; i++) c.lineTo(corners[i][0], corners[i][1]);
    c.closePath();
    c.fill(); c.stroke();
  }

  /* perimeter */
  c.strokeStyle = 'rgba(120,132,150,0.35)';
  const p0 = toMap(-HALF - player.pos.x, -HALF - player.pos.z);
  const p1 = toMap(HALF - player.pos.x, -HALF - player.pos.z);
  const p2 = toMap(HALF - player.pos.x, HALF - player.pos.z);
  const p3 = toMap(-HALF - player.pos.x, HALF - player.pos.z);
  c.beginPath();
  c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.lineTo(p3[0], p3[1]);
  c.closePath(); c.stroke();

  /* enemies */
  c.fillStyle = '#ff5a5a';
  for (const e of enemies) {
    if (e.state === 'dying') continue;
    const dx = e.group.position.x - player.pos.x, dz = e.group.position.z - player.pos.z;
    if (Math.abs(dx) > 60 || Math.abs(dz) > 60) continue;
    const [ex, ey] = toMap(dx, dz);
    c.beginPath(); c.arc(ex, ey, 2.6, 0, Math.PI * 2); c.fill();
  }

  /* pickups */
  for (const p of pickups) {
    const dx = p.mesh.position.x - player.pos.x, dz = p.mesh.position.z - player.pos.z;
    const [ex, ey] = toMap(dx, dz);
    c.fillStyle = p.kind === 'med' ? '#5ad48a' : '#ffd27a';
    c.fillRect(ex - 2, ey - 2, 4, 4);
  }

  /* player arrow (always points up) */
  c.fillStyle = '#e8eef5';
  c.beginPath();
  c.moveTo(cx, cy - 6); c.lineTo(cx - 4.5, cy + 5); c.lineTo(cx + 4.5, cy + 5);
  c.closePath(); c.fill();

  /* north marker */
  const [nx, ny] = toMap(-player.pos.x, -HALF - 6 - player.pos.z);
  c.fillStyle = '#8fa0b3';
  c.font = '9px sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const mx = clamp(nx, 8, S - 8), my = clamp(ny, 8, S - 8);
  c.fillText('N', mx, my);
}

function updateHUD() {
  const w = currentWeapon();
  const ammoEl = $('ammo');
  ammoEl.innerHTML = player.ammo[player.weapon] + ' <small>/ ' +
    (player.reserve[player.weapon] > 900 ? '&infin;' : player.reserve[player.weapon]) + '</small>';
  ammoEl.className = player.ammo[player.weapon] <= w.mag * 0.3 ? 'low' : '';
  $('reloadhint').style.opacity = (player.ammo[player.weapon] === 0 && player.reloading <= 0) ? 1 : 0;

  const hf = $('healthfill');
  hf.style.width = player.health + '%';
  hf.style.background = player.health > 55 ? 'var(--accent)' : player.health > 25 ? '#ffb03c' : 'var(--danger)';

  $('armorbar').style.display = player.armor > 0 ? 'block' : 'none';
  $('armorfill').style.width = player.armor + '%';
  const si = $('shieldind');
  if (player.shieldTtl > 0) {
    si.style.display = 'block';
    si.textContent = (player.shieldRaised ? 'SHIELD RAISED [LMB BASH]' : 'SHIELD [G]') + '  ' + Math.ceil(player.shieldTtl) + 's';
  } else {
    si.style.display = 'none';
  }

  $('score').textContent = state.score;
  $('kills').textContent = state.kills;
  $('wave').textContent = state.wave;

  /* crosshair spread */
  const moveSpread = player.moving ? (player.sprinting ? 10 : 5) : 0;
  const spreadPx = 6 + moveSpread + player.bloom * 700 + (player.adsT > 0.5 ? -3 : 0);
  $('ch-t').style.transform = 'translateY(' + (-spreadPx - 9) + 'px)';
  $('ch-b').style.transform = 'translateY(' + spreadPx + 'px)';
  $('ch-l').style.transform = 'translateX(' + (-spreadPx - 9) + 'px)';
  $('ch-r').style.transform = 'translateX(' + spreadPx + 'px)';
  $('crosshair').style.opacity = player.adsT > 0.7 ? 0.35 : 1;

  /* vignette */
  const lowHp = player.health < 35 ? (0.35 - player.health / 100) * 2.2 : 0;
  $('vignette').style.opacity = clamp(Math.max(dmgFlash, lowHp * (0.6 + 0.4 * Math.sin(state.time * 5))), 0, 1);
}

/* ---------------- post pipeline: HDR buffer, bloom, color grade ---------------- */
const postScene = new THREE.Scene();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
let postRT = null, bloomRT1 = null, bloomRT2 = null;
function resizePost() {
  const w = Math.max(2, renderer.domElement.width | 0);
  const h = Math.max(2, renderer.domElement.height | 0);
  if (postRT) { postRT.dispose(); bloomRT1.dispose(); bloomRT2.dispose(); }
  postRT = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
  bloomRT1 = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1));
  bloomRT2 = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1));
}
resizePost();

const QUAD_VERT = 'varying vec2 vUv;\nvoid main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const brightMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uThreshold: { value: 1.0 }, uKnee: { value: 0.6 } },
  vertexShader: QUAD_VERT,
  fragmentShader: [
    'uniform sampler2D tDiffuse;', 'uniform float uThreshold;', 'uniform float uKnee;',
    'varying vec2 vUv;',
    'void main(){',
    '  vec3 c = texture2D(tDiffuse, vUv).rgb;',
    '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));',
    '  float k = smoothstep(uThreshold, uThreshold + uKnee, l);',
    '  gl_FragColor = vec4(c * k, 1.0);',
    '}',
  ].join('\n'),
  depthTest: false, depthWrite: false, toneMapped: false,
});

const blurMat = new THREE.ShaderMaterial({
  uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) } },
  vertexShader: QUAD_VERT,
  fragmentShader: [
    'uniform sampler2D tDiffuse;', 'uniform vec2 uDir;',
    'varying vec2 vUv;',
    'void main(){',
    '  vec4 sum = texture2D(tDiffuse, vUv) * 0.227027;',
    '  vec2 o1 = uDir * 1.3846;', '  vec2 o2 = uDir * 3.2308;',
    '  sum += (texture2D(tDiffuse, vUv + o1) + texture2D(tDiffuse, vUv - o1)) * 0.3162162;',
    '  sum += (texture2D(tDiffuse, vUv + o2) + texture2D(tDiffuse, vUv - o2)) * 0.0702703;',
    '  gl_FragColor = sum;',
    '}',
  ].join('\n'),
  depthTest: false, depthWrite: false, toneMapped: false,
});

const gradeMat = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: null }, tBloom: { value: null },
    uExposure: { value: 1.18 }, uBloom: { value: 0.4 }, uSat: { value: 1.07 }, uCon: { value: 1.05 },
    uLift: { value: new THREE.Vector3(0.004, 0.007, 0.014) },
    uGain: { value: new THREE.Vector3(1.04, 1.0, 0.98) },
    uVignette: { value: 0.28 }, uGrain: { value: 0.04 }, uTime: { value: 0 },
  },
  vertexShader: QUAD_VERT,
  fragmentShader: [
    'uniform sampler2D tDiffuse;', 'uniform sampler2D tBloom;',
    'uniform float uExposure;', 'uniform float uBloom;', 'uniform float uSat;', 'uniform float uCon;',
    'uniform vec3 uLift;', 'uniform vec3 uGain;',
    'uniform float uVignette;', 'uniform float uGrain;', 'uniform float uTime;',
    'varying vec2 vUv;',
    'vec3 toSRGB(vec3 c){',
    '  vec3 lo = c * 12.92;',
    '  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;',
    '  return mix(hi, lo, vec3(lessThanEqual(c, vec3(0.0031308))));',
    '}',
    'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'void main(){',
    '  vec3 col = texture2D(tDiffuse, vUv).rgb;',
    '  col += texture2D(tBloom, vUv).rgb * uBloom;',
    '  col *= uExposure;',
    '  col = col / (1.0 + col * 0.22);',
    '  col = col * uGain + uLift * (1.0 - col);',
    '  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));',
    '  col = mix(vec3(l), col, uSat);',
    '  col = (col - 0.5) * uCon + 0.5;',
    '  vec2 d = vUv - 0.5;',
    '  col *= 1.0 - uVignette * smoothstep(0.32, 0.85, length(d) * 1.25);',
    '  float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 61.7) - 0.5;',
    '  col += g * uGrain * (0.3 + 0.7 * (1.0 - clamp(l, 0.0, 1.0)));',
    '  gl_FragColor = vec4(toSRGB(max(col, vec3(0.0))), 1.0);',
    '}',
  ].join('\n'),
  depthTest: false, depthWrite: false, toneMapped: false,
});

const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), gradeMat);
postQuad.frustumCulled = false;
postScene.add(postQuad);

function renderPost(time) {
  postQuad.material = brightMat;
  brightMat.uniforms.tDiffuse.value = postRT.texture;
  renderer.setRenderTarget(bloomRT1);
  renderer.render(postScene, postCam);
  for (let i = 0; i < 2; i++) {
    postQuad.material = blurMat;
    blurMat.uniforms.tDiffuse.value = bloomRT1.texture;
    blurMat.uniforms.uDir.value.set(1 / bloomRT1.width, 0);
    renderer.setRenderTarget(bloomRT2);
    renderer.render(postScene, postCam);
    blurMat.uniforms.tDiffuse.value = bloomRT2.texture;
    blurMat.uniforms.uDir.value.set(0, 1 / bloomRT1.height);
    renderer.setRenderTarget(bloomRT1);
    renderer.render(postScene, postCam);
  }
  postQuad.material = gradeMat;
  gradeMat.uniforms.tDiffuse.value = postRT.texture;
  gradeMat.uniforms.tBloom.value = bloomRT1.texture;
  gradeMat.uniforms.uTime.value = time;
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
}

function renderFrame() {
  updateReflection();
  renderer.setRenderTarget(postRT);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderPost(typeof state !== 'undefined' && state.time !== undefined ? state.time : 0);
}

/* ---------------- ambient: dust motes, lamp flicker, water ---------------- */
const dustN = 240;
const dustPos = new Float32Array(dustN * 3);
for (let i = 0; i < dustN; i++) {
  dustPos[i * 3] = rand(-HALF, HALF);
  dustPos[i * 3 + 1] = rand(0.2, 6);
  dustPos[i * 3 + 2] = rand(-HALF, HALF);
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0x8fa3c8, size: 0.035, transparent: true, opacity: 0.35,
  depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
}));
dust.frustumCulled = false;
scene.add(dust);

function updateAmbient(dt, t) {
  for (let i = 0; i < shaftMeshes.length; i++) shaftMeshes[i].material.uniforms.uTime.value = t;
  for (let i = 0; i < lampLights.length; i++) {
    const l = lampLights[i];
    l.intensity = l.userData.base * (0.9 + 0.07 * Math.sin(t * 7.3 + i * 2.1) + 0.03 * Math.sin(t * 31.0 + i));
  }
  if (waterMatRef) {
    waterMatRef.uniforms.uTime.value = t;
    waterMatRef.uniforms.uCam.value.copy(camera.position);
  }
  for (let i = 0; i < dustN; i++) {
    dustPos[i * 3] += Math.sin(t * 0.3 + i * 1.3) * dt * 0.1;
    dustPos[i * 3 + 1] += dt * 0.04 * Math.sin(t * 0.5 + i * 1.7);
    dustPos[i * 3 + 2] += Math.cos(t * 0.25 + i * 0.7) * dt * 0.1;
    if (dustPos[i * 3 + 1] > 6.5) dustPos[i * 3 + 1] = 0.2;
    if (dustPos[i * 3 + 1] < 0.1) dustPos[i * 3 + 1] = 6.0;
  }
  dustGeo.attributes.position.needsUpdate = true;
}

/* ---------------- main loop ---------------- */
const clock = new THREE.Clock();
let menuAngle = 0;

function updatePlayer(dt) {
  /* movement input */
  let fwd = 0, side = 0;
  if (keys['KeyW']) fwd += 1;
  if (keys['KeyS']) fwd -= 1;
  if (keys['KeyD']) side += 1;
  if (keys['KeyA']) side -= 1;

  player.sprinting = !!keys['ShiftLeft'] && fwd > 0 && !player.ads && player.grounded;

  let speed = player.crouch ? SPEED_CROUCH : (player.adsT > 0.5 ? SPEED_ADS : (player.sprinting && !player.shieldRaised ? SPEED_SPRINT : SPEED_WALK));

  const sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
  const wx = (-sinY * fwd + cosY * side);
  const wz = (-cosY * fwd - sinY * side);
  const wl = Math.hypot(wx, wz);
  player.moving = wl > 0.01 && state.mode === 'play';
  if (player.moving) {
    const nx = wx / wl, nz = wz / wl;
    player.vel.x = lerp(player.vel.x, nx * speed, Math.min(1, dt * 12));
    player.vel.z = lerp(player.vel.z, nz * speed, Math.min(1, dt * 12));
  } else {
    player.vel.x = lerp(player.vel.x, 0, Math.min(1, dt * 12));
    player.vel.z = lerp(player.vel.z, 0, Math.min(1, dt * 12));
  }

  /* jump */
  if (keys['Space'] && player.grounded && !player.dead) {
    player.vel.y = JUMP_V;
    player.grounded = false;
  }

  player.vel.y -= GRAV * dt;
  player.pos.x += player.vel.x * dt;
  player.pos.z += player.vel.z * dt;
  resolveXZ(player.pos, PLAYER_R, true);

  player.pos.y += player.vel.y * dt;
  const sh = standHeight(player.pos, PLAYER_R);
  if (player.pos.y <= sh && player.vel.y <= 0) {
    player.pos.y = sh;
    player.vel.y = 0;
    player.grounded = true;
  } else if (player.pos.y > sh + 0.01) {
    player.grounded = false;
  }

  /* head bob */
  const hspeed = Math.hypot(player.vel.x, player.vel.z);
  if (player.moving && player.grounded && player.adsT < 0.5) {
    player.bobT += dt * hspeed * 1.6;
  }

  /* firing */
  player.fireCd -= dt;
  player.switchT -= dt;
  if (player.reloading > 0) {
    player.reloading -= dt;
    if (player.reloading <= 0) { player.reloading = 0; finishReload(); }
  }
  const w = currentWeapon();
  if (triggerHeld && (w.auto || triggerPressed) && player.switchT <= 0) fireWeapon();
  triggerPressed = false;

  /* ADS */
  player.ads = rmbHeld && !player.sprinting && player.switchT <= 0;
  player.adsT = clamp(player.adsT + (player.ads ? dt * 7 : -dt * 7), 0, 1);

  /* recoil recovery + bloom decay */
  player.recoilP = lerp(player.recoilP, 0, Math.min(1, dt * 7));
  player.recoilY = lerp(player.recoilY, 0, Math.min(1, dt * 7));
  player.bloom = Math.max(0, player.bloom - dt * 0.06);
  gunKick = lerp(gunKick, 0, Math.min(1, dt * 10));

  /* shield timers */
  if (player.bashCd > 0) player.bashCd -= dt;
  if (player.shieldTtl > 0) {
    player.shieldTtl -= dt;
    if (player.shieldTtl <= 0) {
      player.shieldTtl = 0;
      if (player.shieldRaised) { player.shieldRaised = false; updateShieldVisual(); }
    }
  }

  /* health regen */
  player.regenDelay -= dt;
  if (player.regenDelay <= 0 && player.health < 100) {
    player.health = Math.min(100, player.health + 18 * dt);
  }

  dmgFlash = Math.max(0, dmgFlash - dt * 1.6);

  /* camera */
  const eye = eyeHeight();
  camera.position.set(player.pos.x, player.pos.y + eye, player.pos.z);
  camera.rotation.y = player.yaw + player.recoilY;
  camera.rotation.x = player.pitch + player.recoilP;
  camera.rotation.z = 0;

  /* shake */
  if (shake > 0.001) {
    camera.position.x += rand(-1, 1) * shake * 0.06;
    camera.position.y += rand(-1, 1) * shake * 0.06;
    camera.rotation.z += rand(-1, 1) * shake * 0.02;
    shake *= Math.pow(0.001, dt);
  }

  /* FOV */
  let targetFov = 75;
  if (player.sprinting) targetFov = 83;
  if (player.adsT > 0) targetFov = lerp(75, currentWeapon().adsFov, player.adsT);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, Math.min(1, dt * 10));
    camera.updateProjectionMatrix();
  }

  /* viewmodel */
  const vm = viewmodels[player.weapon];
  const hip = HIP_POS[player.weapon];
  const adsPos = new THREE.Vector3(0, -0.095, -0.34);
  const t = player.adsT;
  vm.position.lerpVectors(hip, adsPos, t);
  const bobX = Math.sin(player.bobT) * 0.006 * (1 - t) * (player.moving ? 1 : 0);
  const bobY = Math.abs(Math.cos(player.bobT)) * 0.005 * (1 - t) * (player.moving ? 1 : 0);
  vm.position.x += bobX;
  vm.position.y += bobY;
  vm.position.z += gunKick * 0.5;
  const reloadDip = player.reloading > 0 ? Math.sin((1 - player.reloading / currentWeapon().reload) * Math.PI) : 0;
  vm.rotation.x = reloadDip * 0.55 + (player.sprinting ? 0.25 : 0);
  vm.rotation.y = player.sprinting ? 0.35 : 0;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  state.time += dt;

  if (state.mode === 'menu') {
    menuAngle += dt * 0.12;
    const r = 46;
    camera.position.set(Math.cos(menuAngle) * r, 14, Math.sin(menuAngle) * r);
    camera.lookAt(0, 2, 0);
  } else if (state.mode === 'play') {
    updatePlayer(dt);
    for (const e of enemies) updateEnemy(e, dt);
    updatePickups(dt);
    updateWaves(dt);
    updateDamageIndicators(dt);
    updateHUD();
    drawMinimap();
  } else if (state.mode === 'dead') {
    /* slow death cam */
    camera.rotation.z = lerp(camera.rotation.z, 0.5, Math.min(1, dt * 2));
    camera.position.y = lerp(camera.position.y, player.pos.y + 0.4, Math.min(1, dt * 2));
  }

  sparks.update(dt);
  blood.update(dt);
  smoke.update(dt);
  updateTracers(dt);
  updateDecals(dt);
  updateDamageNumbers(dt);
  updateFlash(dt);
  updateAmbient(dt, typeof state !== 'undefined' && state.time !== undefined ? state.time : 0);

  renderFrame();
}
animate();

/* test hooks */
window.__game = {
  deploy,
  mode: () => state.mode,
  state, player, enemies, camera, scene,
  spawnEnemy,
  fireWeapon,
  damagePlayer: playerDamage,
  keys,
  setKeys: (obj) => Object.assign(keys, obj),
  tick: (dt) => {
    updatePlayer(dt);
    for (const e of enemies) updateEnemy(e, dt);
    updatePickups(dt);
    updateWaves(dt);
    updateDamageIndicators(dt);
    updateHUD();
    drawMinimap();
    sparks.update(dt); blood.update(dt); smoke.update(dt);
    updateTracers(dt); updateDecals(dt); updateDamageNumbers(dt); updateFlash(dt);
    updateAmbient(dt, typeof state !== 'undefined' && state.time !== undefined ? state.time : 0);
    scene.updateMatrixWorld(true);
    state.time += dt;
  },
  playerDie,
  render: () => renderFrame(),
};

})();
// Galway 会議室の 3D 表示（版 0.9）。時間平均の温度・風速を 3 枚の断面で見せ、入口から入った空気の粒を時間平均の流れに乗せて動かす。
// 使い方：window.G3D（galway3d_data.js）と THREE（r128 以降）を先に読み、Galway3D.mount(要素, {controls:true}) を呼ぶ。
// 動画の書き出し（render_video.mjs）も同じコードを使う。
(function () {
  'use strict';
  const BANDS = 12;
  function band(t) { // 0〜1 → 帯で塗る虹色（青 → 水色 → 緑 → 黄 → 赤）
    t = Math.min(0.9999, Math.max(0, t));
    const b = Math.floor(t * BANDS) / (BANDS - 1);
    const h = (1 - b) * 240 / 360, s = 0.85, l = 0.5;
    const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
    return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
  }
  const RANGE = { T: [22, 27, '温度', '℃'], S: [0, 0.6, '風速', 'm/s'] };
  function dec(b64, Arr) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Arr(u.buffer); }

  function mount(el, opt) {
    opt = opt || {};
    const G = window.G3D, THREE = window.THREE;
    const nx = G.nx, ny = G.ny, nz = G.nz, h = G.h, x0 = G.x0, y0 = G.y0, z0 = G.z0, L = G.L;
    const data = {};
    for (const n of G.order) {
      const c = G.cases[n]; const T8 = dec(c.T, Uint8Array), U8 = dec(c.U, Int8Array);
      const N = nx * ny * nz, T = new Float32Array(N), S = new Float32Array(N), U = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        if (T8[i] === 0) { T[i] = NaN; S[i] = NaN; continue; }
        T[i] = 20 + (T8[i] - 1) / 254 * 15;
        const u = U8[3 * i] / 100, v = U8[3 * i + 1] / 100, w = U8[3 * i + 2] / 100;
        U[3 * i] = u; U[3 * i + 1] = v; U[3 * i + 2] = w; S[i] = Math.hypot(u, v, w);
      }
      const wg = {};
      if (c.wedge) for (const k in c.wedge) {
        const q = c.wedge[k], n3 = q.n[0] * q.n[1] * q.n[2], a = dec(q.T, Uint8Array), b = dec(q.U, Int8Array), WT = new Float32Array(n3), WU = new Float32Array(n3 * 3);
        for (let i = 0; i < n3; i++) { WT[i] = a[i] === 0 ? NaN : 20 + (a[i] - 1) / 254 * 15; WU[3 * i] = b[3 * i] / 100; WU[3 * i + 1] = b[3 * i + 1] / 100; WU[3 * i + 2] = b[3 * i + 2] / 100; }
        wg[k] = { o: q.o, n: q.n, h: q.h, T: WT, U: WU };
      }
      data[n] = { T, S, U, label: c.label, wedge: wg };
    }
    const W = opt.width || el.clientWidth || 800, Hh = opt.height || Math.round(W * 0.62);
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!opt.preserve });
    renderer.setPixelRatio(opt.pixelRatio || Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(W, Hh); el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const bg = opt.background || getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#ffffff';
    scene.background = new THREE.Color(bg || '#ffffff');
    const cam = new THREE.PerspectiveCamera(40, W / Hh, 0.05, 100);
    const target = new THREE.Vector3(L[0] / 2, 1.1, L[2] / 2);
    cam.position.set(L[0] + 3.4, 5.2, L[2] + 3.6); cam.lookAt(target);
    let controls = null;
    if (opt.controls && THREE.OrbitControls) { controls = new THREE.OrbitControls(cam, renderer.domElement); controls.target.copy(target); controls.update(); }
    const LK = (+THREE.REVISION >= 155) ? Math.PI : 1;   // r155 以降は光の強さの単位が違う
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 0.95 * LK));
    const dl = new THREE.DirectionalLight(0xffffff, 0.55 * LK); dl.position.set(6, 9, 7); scene.add(dl);

    // ---- 部屋の形
    const COL = { room: [0xdfe4e8, 0.10], glass: [0x7fb8e0, 0.30], open: [0x2fa84f, 0.55], table: [0xc8b08a, 1], chair: [0x6d7a86, 1], person: [0xd9a27a, 1],
      laptop: [0x30363c, 1], panel: [0xb9c2c9, 0.9], column: [0xa7adb3, 1] };
    const groups = {};
    for (const [kind, p] of G.faces) {
      if (!groups[kind]) groups[kind] = [];
      const q = []; for (let i = 0; i < p.length; i += 3) q.push([p[i], p[i + 1], p[i + 2]]);
      for (let i = 1; i < q.length - 1; i++) groups[kind].push(...q[0], ...q[i], ...q[i + 1]);
    }
    for (const kind in groups) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(groups[kind], 3)); g.computeVertexNormals();
      const [c, a] = COL[kind] || [0xcccccc, 1];
      const m = new THREE.MeshLambertMaterial({ color: c, transparent: a < 1, opacity: a, side: THREE.DoubleSide, depthWrite: a >= 1 });
      scene.add(new THREE.Mesh(g, m));
    }
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L[0], L[1], L[2])), new THREE.LineBasicMaterial({ color: 0x55606a }));
    edges.position.set(L[0] / 2, L[1] / 2, L[2] / 2); scene.add(edges);
    for (const [px, pz] of G.poles) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(px, 0, pz), new THREE.Vector3(px, 1.75, pz)]);
      scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x111111 })));
    }

    // ---- 入口・出口の札
    function label(text, x, y, z, col) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
      g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(4, 14, 504, 100, 18); else g.rect(4, 14, 504, 100); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 66);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
      sp.position.set(x, y, z); sp.scale.set(0.9, 0.225, 1); sp.renderOrder = 10; scene.add(sp); return sp;
    }
    const ix = (G.inlet.x[0] + G.inlet.x[1]) / 2, oz = (G.outlet.z[0] + G.outlet.z[1]) / 2;
    label('入口（東の窓）', ix, G.inlet.y[1] + 0.45, -0.25, '#1f7a3f');
    label('出口（北の窓）', -0.25, G.outlet.y[1] + 0.45, oz, '#b03a2e');
    for (const [o, d, c] of [[[ix, 0.65, -0.75], [0, 0.35, 0.9], 0x1f7a3f], [[-0.15, 1.2, oz], [-1, 0, 0], 0xb03a2e]]) {
      const dir = new THREE.Vector3(...d).normalize(); scene.add(new THREE.ArrowHelper(dir, new THREE.Vector3(...o), 0.55, c, 0.2, 0.12));
    }

    // ---- 図 3 と同じ精巧なモデル（model_export.py が書き出した room.json・people.bin・tex/）
    const simple = [];   // 箱を組んだ簡単な形（モデルが読めたら隠す）
    scene.children.forEach(o => { if (o.isMesh) simple.push(o); });
    function loadModel(base, mopt) {
      mopt = mopt || {};
      const TL = new THREE.TextureLoader(), texCache = {};
      const tex = (f) => { if (!texCache[f]) { const t = TL.load(base + 'tex/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace; texCache[f] = t; } return texCache[f]; };
      return Promise.all([fetch(base + 'room.json').then(r => r.json()), fetch(base + 'people.b64.txt').then(r => r.text()).then(t => { const b = atob(t.trim()), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; })]).then(([R, B]) => {
        const hide = new Set(mopt.cutaway === false ? [] : R.hide_cutaway);
        const mats = {};
        for (const k in R.mats) {
          const m = R.mats[k], col = new THREE.Color(m.c[0], m.c[1], m.c[2]);
          const o = { color: col, roughness: m.rough, metalness: Math.min(0.6, m.metal) };
          if (m.op < 1) { o.transparent = true; o.opacity = 0.18; o.depthWrite = false; }
          if (m.emis) { o.emissive = new THREE.Color(m.emis[0], m.emis[1], m.emis[2]); o.emissiveIntensity = 0.5; }
          if (m.tex) o.map = tex(m.tex + '.jpg');
          mats[k] = new THREE.MeshStandardMaterial(o); mats[k].userData.ts = m.ts || 1;
        }
        const grp = new THREE.Group();
        for (const p of R.parts) {
          if (hide.has(p.mat)) continue;
          let g;
          if (p.t === 'box') {
            const sx = p.hi[0] - p.lo[0], sy = p.hi[1] - p.lo[1], sz = p.hi[2] - p.lo[2];
            g = new THREE.BoxGeometry(Math.max(sx, 1e-4), Math.max(sy, 1e-4), Math.max(sz, 1e-4));
            g.translate((p.lo[0] + p.hi[0]) / 2, (p.lo[1] + p.hi[1]) / 2, (p.lo[2] + p.hi[2]) / 2);
            const ts = mats[p.mat].userData.ts, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
            for (let i = 0; i < P.count; i++) {   // 箱の貼り方：模様 1 枚が実寸 ts m
              const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = Math.abs(N.getX(i)), ny = Math.abs(N.getY(i));
              if (nx > 0.5) U.setXY(i, z / ts, y / ts); else if (ny > 0.5) U.setXY(i, x / ts, z / ts); else U.setXY(i, x / ts, y / ts);
            }
            if (p.m) g.applyMatrix4(new THREE.Matrix4().fromArray(p.m));
          } else {
            const a = new THREE.Vector3(...p.a), b = new THREE.Vector3(...p.b), d = b.clone().sub(a), L_ = d.length();
            g = new THREE.CylinderGeometry(p.r, p.r, Math.max(L_, 1e-4), 18);
            g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())));
            g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
          }
          grp.add(new THREE.Mesh(g, mats[p.mat]));
        }
        for (const pp of R.people) for (const m of pp.meshes) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(B, m.off, m.nv * 3), 3));
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(B, m.off + m.nv * 12, m.nv * 2), 2));
          g.setIndex(new THREE.BufferAttribute(new Uint32Array(B, m.off + m.nv * 20, m.ni), 1)); g.computeVertexNormals();
          const o = { color: new THREE.Color(m.kd[0], m.kd[1], m.kd[2]), roughness: 0.75, metalness: 0, side: THREE.DoubleSide };
          if (m.tex) o.map = tex(m.tex);
          if (m.alpha) { o.transparent = true; o.alphaTest = 0.45; o.depthWrite = false; }
          const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial(o)); if (m.alpha) mesh.renderOrder = 2; grp.add(mesh);
        }
        scene.add(grp); simple.forEach(o => { o.visible = false; });
        scene.add(new THREE.AmbientLight(0xffffff, 0.45 * LK));                              // 部屋の中を明るく
        for (const a in planes) { planes[a].mesh.material.opacity = 0.62; }                // 家具と人が透けて見えるように
        return grp;
      });
    }
    // ---- 断面
    const idx = (i, j, k) => (i * ny + j) * nz + k;
    function quad(p00, p10, p11, p01) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...p00, ...p10, ...p11, ...p01], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); return g;
    }
    const xa = [x0 - h / 2, x0 + (nx - 0.5) * h], ya = [y0 - h / 2, y0 + (ny - 0.5) * h], za = [z0 - h / 2, z0 + (nz - 0.5) * h];
    const planes = {
      y: { n: ny, nu: nx, nv: nz, at: (j, u, v) => idx(u, j, v), geo: () => quad([xa[0], 0, za[0]], [xa[1], 0, za[0]], [xa[1], 0, za[1]], [xa[0], 0, za[1]]), pos: (j) => [0, y0 + j * h, 0] },
      x: { n: nx, nu: nz, nv: ny, at: (i, u, v) => idx(i, v, u), geo: () => quad([0, ya[0], za[0]], [0, ya[0], za[1]], [0, ya[1], za[1]], [0, ya[1], za[0]]), pos: (i) => [x0 + i * h, 0, 0] },
      z: { n: nz, nu: nx, nv: ny, at: (k, u, v) => idx(u, v, k), geo: () => quad([xa[0], ya[0], 0], [xa[1], ya[0], 0], [xa[1], ya[1], 0], [xa[0], ya[1], 0]), pos: (k) => [0, 0, z0 + k * h] },
    };
    const state = { case: G.order[0], field: 'T', idx: { x: 25, y: 10, z: 4 }, show: { x: false, y: true, z: false }, speed: 3, play: true };
    for (const a in planes) {
      const P = planes[a]; P.buf = new Uint8Array(P.nu * P.nv * 4);
      P.tex = new THREE.DataTexture(P.buf, P.nu, P.nv, THREE.RGBAFormat); P.tex.magFilter = THREE.NearestFilter; P.tex.minFilter = THREE.NearestFilter;
      P.mesh = new THREE.Mesh(P.geo(), new THREE.MeshBasicMaterial({ map: P.tex, transparent: true, side: THREE.DoubleSide, opacity: 0.92, depthWrite: false }));
      scene.add(P.mesh);
    }
    function paint(a) {
      const P = planes[a], D = data[state.case], F = state.field === 'T' ? D.T : D.S, [lo, hi] = RANGE[state.field];
      const j = state.idx[a];
      for (let v = 0; v < P.nv; v++) for (let u = 0; u < P.nu; u++) {
        const val = F[P.at(j, u, v)], o = (v * P.nu + u) * 4;
        if (!(val === val)) { P.buf[o + 3] = 0; continue; }
        const c = band((val - lo) / (hi - lo)); P.buf[o] = c[0]; P.buf[o + 1] = c[1]; P.buf[o + 2] = c[2]; P.buf[o + 3] = 235;
      }
      P.tex.needsUpdate = true; const p = P.pos(j); P.mesh.position.set(p[0], p[1], p[2]); P.mesh.visible = state.show[a];
    }
    const paintAll = () => { for (const a in planes) paint(a); };

    // ---- 空気の粒（時間平均の流れに乗せる）
    const NP = opt.particles || 3200, TRAIL = 0.5;
    const pos = new Float32Array(NP * 3), age = new Float32Array(NP), life = new Float32Array(NP), back = new Uint8Array(NP);
    // 粒は流れの向きの小さな円すい（線は WebGL では太くできないため）。長さは速さに、太さは opt.arrow に比例
    const AR = opt.arrow || 1;
    const cone = new THREE.ConeGeometry(0.014 * AR, 1, 6); cone.translate(0, -0.5, 0);   // 先が原点、根元が −Y
    const arrows = new THREE.InstancedMesh(cone, new THREE.MeshLambertMaterial({ color: 0xffffff }), NP);
    arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(arrows);
    const lines = arrows;
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
    const hide = (p) => { _m.makeScale(0, 0, 0); arrows.setMatrixAt(p, _m); };
    const counts = { out: 0, back: 0 };   // 出口のくさびから外へ出た粒、入口のくさびから外へ戻った粒
    let seeds = [];
    function buildSeeds() { // 入口のくさびの下のすき間（各柱のいちばん下のメッシュの中のセル）で上向きに入る所。上向きの速さで重み
      seeds = []; const W = data[state.case].wedge.in; if (!W) return;
      const [a, b, c] = W.n;
      for (let i = 0; i < a; i++) for (let k = 0; k < c; k++) {
        if (W.o[2] + k * W.h > -0.02) continue;
        for (let j = 0; j < b; j++) {
          const id = (i * b + j) * c + k; if (!(W.T[id] === W.T[id])) continue;
          const v = W.U[3 * id + 1]; if (v > 0.05 && W.o[1] + j * W.h < 1.0) seeds.push([W.o[0] + i * W.h, W.o[1] + j * W.h, W.o[2] + k * W.h, v]); break;
        }
      }
      for (let j = 0; j < b; j++) for (let k = 0; k < c; k++) {   // 三角から入る所（くさびの南北の端で、くさびの内向きの速さ）
        if (W.o[2] + k * W.h > -0.02) continue;
        for (const [i0, d] of [[0, 1], [a - 1, -1]]) {
          for (let i = i0; i >= 0 && i < a; i += d) {
            const id = (i * b + j) * c + k; if (!(W.T[id] === W.T[id])) continue;
            const u = W.U[3 * id] * d; if (u > 0.05) seeds.push([W.o[0] + i * W.h, W.o[1] + j * W.h, W.o[2] + k * W.h, u]); break;
          }
        }
      }
      let s = 0; for (const q of seeds) { s += q[3]; q[4] = s; } seeds.total = s;
    }
    let rnd = 12345; const rand = () => (rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    function spawn(p) {
      const r = rand() * seeds.total; let lo = 0, hi = seeds.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (seeds[m][4] < r) lo = m + 1; else hi = m; }
      const q = seeds[lo], hw = data[state.case].wedge.in.h;
      pos[3 * p] = q[0] + (rand() - 0.5) * hw; pos[3 * p + 1] = q[1] + (rand() - 0.5) * hw; pos[3 * p + 2] = q[2] + (rand() - 0.5) * hw;
      age[p] = 0; life[p] = 240 + rand() * 120; back[p] = 0;
    }
    function vel(px, py, pz, out) { // 三線形の内挿。固体の中の点を含めば止まる
      const fi = (px - x0) / h, fj = (py - y0) / h, fk = (pz - z0) / h;
      const i = Math.max(0, Math.min(nx - 2, Math.floor(fi))), j = Math.max(0, Math.min(ny - 2, Math.floor(fj))), k = Math.max(0, Math.min(nz - 2, Math.floor(fk)));
      const a = Math.min(1, Math.max(0, fi - i)), b = Math.min(1, Math.max(0, fj - j)), c = Math.min(1, Math.max(0, fk - k));
      const D = data[state.case]; out[0] = out[1] = out[2] = 0; let t = 0, wsum = 0;
      for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) for (let dk = 0; dk < 2; dk++) {
        const id = idx(i + di, j + dj, k + dk); if (!(D.T[id] === D.T[id])) continue;
        const w = (di ? a : 1 - a) * (dj ? b : 1 - b) * (dk ? c : 1 - c); wsum += w;
        out[0] += w * D.U[3 * id]; out[1] += w * D.U[3 * id + 1]; out[2] += w * D.U[3 * id + 2]; t += w * D.T[id];
      }
      if (wsum < 0.3) return (pz < 0.05 || px < 0.05) && wsum > 0 ? (out[0] /= wsum, out[1] /= wsum, out[2] /= wsum, 20.82) : NaN;
      out[0] /= wsum; out[1] /= wsum; out[2] /= wsum; return t / wsum;
    }
    function velW(W, px, py, pz, out) { // くさびの格子の三線形の内挿。メッシュの外（外気）なら NaN
      const fi = (px - W.o[0]) / W.h, fj = (py - W.o[1]) / W.h, fk = (pz - W.o[2]) / W.h, [a, b, c] = W.n;
      if (fi < 0 || fj < 0 || fk < 0 || fi > a - 1 || fj > b - 1 || fk > c - 1) return NaN;
      const i = Math.min(a - 2, Math.floor(fi)), j = Math.min(b - 2, Math.floor(fj)), k = Math.min(c - 2, Math.floor(fk)), u = fi - i, v = fj - j, w = fk - k;
      out[0] = out[1] = out[2] = 0; let t = 0, ws = 0;
      for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) for (let dk = 0; dk < 2; dk++) {
        const id = ((i + di) * b + j + dj) * c + k + dk; if (!(W.T[id] === W.T[id])) continue;
        const q = (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w); ws += q; out[0] += q * W.U[3 * id]; out[1] += q * W.U[3 * id + 1]; out[2] += q * W.U[3 * id + 2]; t += q * W.T[id];
      }
      if (ws < 0.25) return NaN; out[0] /= ws; out[1] /= ws; out[2] /= ws; return t / ws;
    }
    const where = (x, y, z) => z < 0 ? 'in' : x < 0 ? 'out' : 'room';
    const velAt = (x, y, z, o) => { const w = where(x, y, z), D = data[state.case]; return w === 'room' ? vel(x, y, z, o) : (D.wedge[w] ? velW(D.wedge[w], x, y, z, o) : NaN); };
    const v1 = [0, 0, 0], v2 = [0, 0, 0];
    function resetParticles() { buildSeeds(); counts.out = counts.back = 0; for (let p = 0; p < NP; p++) { spawn(p); age[p] = -rand() * 60; } }
    function step(dt) {
      const [lo, hi] = RANGE.T;
      for (let p = 0; p < NP; p++) {
        if (age[p] < 0) { age[p] += dt; hide(p); continue; }
        let x = pos[3 * p], y = pos[3 * p + 1], z = pos[3 * p + 2];
        const w0 = where(x, y, z);
        let t = velAt(x, y, z, v1);
        if (t === t) { const t2 = velAt(x + 0.5 * dt * v1[0], y + 0.5 * dt * v1[1], z + 0.5 * dt * v1[2], v2); if (t2 === t2) { v1[0] = v2[0]; v1[1] = v2[1]; v1[2] = v2[2]; } }
        if (!(t === t)) {                       // メッシュの外へ出た：くさびから外気へ出たなら数える
          if (w0 === 'in' && age[p] > 0.5) counts.back++; else if (w0 === 'out') counts.out++;
          spawn(p); hide(p); continue;
        }
        x += dt * v1[0]; y += dt * v1[1]; z += dt * v1[2]; age[p] += dt;
        const sp = Math.hypot(v1[0], v1[1], v1[2]);
        if (where(x, y, z) === 'room' && (x > L[0] - 0.03 || y < 0.02 || y > L[1] - 0.02 || z > L[2] - 0.03)) { spawn(p); hide(p); continue; }
        if (age[p] > life[p] || (sp < 0.004 && age[p] > 5)) { spawn(p); hide(p); continue; }
        pos[3 * p] = x; pos[3 * p + 1] = y; pos[3 * p + 2] = z;
        const tl = Math.max(0.05, Math.min(0.20, 0.7 * sp)) * AR;
        _d.set(v1[0], v1[1], v1[2]).multiplyScalar(1 / (sp || 1)); _q.setFromUnitVectors(_up, _d);
        _p.set(x, y, z); _s.set(1, tl, 1); _m.compose(_p, _q, _s); arrows.setMatrixAt(p, _m);
        const c = band((t - lo) / (hi - lo)); _c.setRGB(c[0] / 255, c[1] / 255, c[2] / 255); arrows.setColorAt(p, _c);
      }
      arrows.instanceMatrix.needsUpdate = true; if (arrows.instanceColor) arrows.instanceColor.needsUpdate = true;
    }

    const api = {
      THREE, scene, camera: cam, renderer, target, data, state, planes,
      setCase(n) { state.case = n; paintAll(); resetParticles(); },
      setField(f) { state.field = f; paintAll(); },
      setPlane(a, i, show) { if (i !== undefined && i !== null) state.idx[a] = Math.max(0, Math.min(planes[a].n - 1, i)); if (show !== undefined) state.show[a] = show; paint(a); },
      planeValue(a) { return [x0, y0, z0][{ x: 0, y: 1, z: 2 }[a]] + state.idx[a] * h; },
      counts, loadModel, step, render() { renderer.render(scene, cam); }, resetParticles, range: RANGE, band,
      showParticles(b) { lines.visible = b; }, resize(w, hh) { renderer.setSize(w, hh); cam.aspect = w / hh; cam.updateProjectionMatrix(); },
    };
    paintAll(); resetParticles();
    if (!opt.noLoop) {
      let last = performance.now();
      const loop = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (state.play) { const sub = Math.max(1, Math.ceil(state.speed * dt / 0.05)); for (let s = 0; s < sub; s++) step(state.speed * dt / sub); }
        if (controls) controls.update(); renderer.render(scene, cam); requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    return api;
  }
  window.Galway3D = { mount, band };
})();

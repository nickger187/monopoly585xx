// Lüdenscheid-Gebäude: Häuser im Stil ihrer Farbgruppe, Hotels als Wahrzeichen.
// Alles prozedural (Canvas-Texturen + einfache Geometrie), keine Modelldateien.
// Markierungen für den Nachtmodus: userData.windows (leuchtende Fenster), userData.beacon (Leuchtschilder).
import * as THREE from 'three';

// Stil je Farbgruppe
const STYLES = {
  brown: { tex: 'fachwerk', roof: 'gable', roofColor: '#8d3b2a' },
  lightblue: { tex: 'slate', roof: 'gable', roofColor: '#46505d' },
  pink: { tex: 'plaster', wall: '#f0c8cf', roof: 'mansard', roofColor: '#55606d' },
  orange: { tex: 'brick', roof: 'gable', roofColor: '#463830' },
  red: { tex: 'fachwerk', roof: 'hip', roofColor: '#6d2a20' },
  yellow: { tex: 'slate', roof: 'hip', roofColor: '#46505d' },
  green: { tex: 'glass', wall: '#e8edf1', roof: 'flat', roofColor: '#9aa5ae' },
  darkblue: { tex: 'city', wall: '#d9cfbd', roof: 'flat', roofColor: '#7d746a', tall: true },
};

// ---------- Texturen ----------
const texCache = new Map();
function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Fassade mit Fenstern: day = Farbtextur, night = Leuchttextur (nur beleuchtete Fenster)
function facade(tex, cols, rows, wall = '#ddd') {
  const key = `${tex}|${cols}|${rows}|${wall}`;
  if (texCache.has(key)) return texCache.get(key);
  const cw = 32; const ch = 32;
  const make = (night) => {
    const c = document.createElement('canvas');
    c.width = cols * cw; c.height = rows * ch;
    const g = c.getContext('2d');
    const W = c.width; const H = c.height;
    if (night) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); } else {
      switch (tex) {
        case 'fachwerk': {
          g.fillStyle = '#f1ead9'; g.fillRect(0, 0, W, H);
          g.strokeStyle = '#4b2e1d'; g.lineWidth = 3;
          g.strokeRect(1.5, 1.5, W - 3, H - 3);
          for (let y = 1; y < rows; y++) { g.beginPath(); g.moveTo(0, y * ch); g.lineTo(W, y * ch); g.stroke(); }
          for (let x = 0; x <= cols; x++) { g.beginPath(); g.moveTo(x * cw, 0); g.lineTo(x * cw, H); g.stroke(); }
          // Andreaskreuze unter den Fenstern
          g.lineWidth = 2.5;
          for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
            const x0 = x * cw; const y0 = y * ch + 24;
            g.beginPath(); g.moveTo(x0 + 3, y0); g.lineTo(x0 + cw - 3, y * ch + ch - 2);
            g.moveTo(x0 + cw - 3, y0); g.lineTo(x0 + 3, y * ch + ch - 2); g.stroke();
          }
          break;
        }
        case 'slate': {
          g.fillStyle = '#5f6a78'; g.fillRect(0, 0, W, H);
          g.strokeStyle = '#748090'; g.lineWidth = 1;
          for (let y = 2; y < H; y += 4) {
            for (let x = (y / 4) % 2 ? 0 : 3; x < W; x += 6) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI); g.stroke(); }
          }
          break;
        }
        case 'brick': {
          g.fillStyle = '#9b4a32'; g.fillRect(0, 0, W, H);
          g.fillStyle = '#7a3624';
          for (let y = 0; y < H; y += 4) {
            g.fillRect(0, y, W, 1);
            for (let x = (y / 4) % 2 ? 0 : 4; x < W; x += 8) g.fillRect(x, y, 1, 4);
          }
          break;
        }
        case 'glass': {
          g.fillStyle = wall; g.fillRect(0, 0, W, H);
          break;
        }
        default: { // plaster, city
          g.fillStyle = wall; g.fillRect(0, 0, W, H);
          g.fillStyle = 'rgba(255,255,255,.55)';
          for (let y = 0; y < rows; y++) g.fillRect(0, y * ch, W, 2);
          g.fillStyle = 'rgba(0,0,0,.12)';
          g.fillRect(0, H - 4, W, 4);
        }
      }
    }
    // Fenster
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < rows; y++) {
        const lit = (x * 7 + y * 3 + cols + rows) % 5 !== 0;
        let wx = x * cw + 10; let wy = y * ch + 6; let ww = 12; let wh = 15;
        if (tex === 'glass') { wx = x * cw + 2; wy = y * ch + 3; ww = cw - 4; wh = ch - 6; }
        if (tex === 'city') { wx = x * cw + 11; ww = 10; wh = 19; }
        if (night) {
          g.fillStyle = lit ? (tex === 'glass' ? '#ffe6b0' : '#ffd27a') : '#000';
          g.fillRect(wx, wy, ww, wh);
          continue;
        }
        if (tex === 'slate') { g.fillStyle = '#2f8a45'; g.fillRect(wx - 6, wy - 1, 4, wh + 2); g.fillRect(wx + ww + 2, wy - 1, 4, wh + 2); }
        if (tex !== 'glass') { g.fillStyle = tex === 'brick' ? '#d8cbb0' : '#fbfbf6'; g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4); }
        g.fillStyle = tex === 'glass' ? '#5d7f97' : '#34495c';
        g.fillRect(wx, wy, ww, wh);
        g.fillStyle = 'rgba(255,255,255,.35)';
        if (tex === 'glass') { g.fillRect(wx + ww / 2 - 0.5, wy, 1, wh); g.fillRect(wx, wy + wh / 2, ww, 1); } else { g.fillRect(wx + ww / 2 - 0.5, wy, 1, wh); }
      }
    }
    return canvasTex(c);
  };
  const res = { day: make(false), night: make(true) };
  texCache.set(key, res);
  return res;
}

function signTex(text, bg, fg = '#fff') {
  const key = `sign|${text}|${bg}`;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 128, 32);
  g.fillStyle = fg; g.font = '900 22px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 17);
  const t = canvasTex(c);
  texCache.set(key, t);
  return t;
}

function clockTex() {
  if (texCache.has('clock')) return texCache.get('clock');
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f3e6'; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2b2b2b'; g.lineWidth = 3; g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.fillStyle = '#2b2b2b'; g.fillRect(32 + Math.sin(a) * 24 - 1.5, 32 - Math.cos(a) * 24 - 1.5, 3, 3);
  }
  g.lineWidth = 3.5; g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 14); g.moveTo(32, 32); g.lineTo(44, 36); g.stroke();
  const t = canvasTex(c);
  texCache.set('clock', t);
  return t;
}

// ---------- Bausteine ----------
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });

function body(w, h, d, style, cols, rows, y0 = 0) {
  const f = facade(style.tex, cols, rows, style.wall);
  const mat = new THREE.MeshStandardMaterial({ map: f.day, roughness: 0.55, emissive: '#ffffff', emissiveMap: f.night, emissiveIntensity: 0 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.y = y0 + h / 2;
  m.userData.windows = true;
  return m;
}

function roof(type, w, d, h, color, y) {
  let geo;
  if (type === 'gable') {
    // Satteldach, First parallel zur Straße
    const s = new THREE.Shape();
    s.moveTo(-d / 2 - 0.012, 0); s.lineTo(d / 2 + 0.012, 0); s.lineTo(0, h); s.lineTo(-d / 2 - 0.012, 0);
    geo = new THREE.ExtrudeGeometry(s, { depth: w + 0.02, bevelEnabled: false });
    geo.translate(0, 0, -(w + 0.02) / 2);
    geo.rotateY(Math.PI / 2);
  } else if (type === 'hip' || type === 'mansard') {
    const top = type === 'mansard' ? 0.55 : 0;
    geo = new THREE.CylinderGeometry(Math.max(w, d) * 0.72 * top, Math.max(w, d) * 0.74, h, 4, 1);
    geo.rotateY(Math.PI / 4);
    geo.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
    geo.translate(0, h / 2, 0);
  } else {
    // Flachdach mit Attika
    geo = new THREE.BoxGeometry(w + 0.01, 0.014, d + 0.01);
    geo.translate(0, 0.007, 0);
  }
  const m = new THREE.Mesh(geo, std(color, { roughness: 0.7 }));
  m.position.y = y;
  return m;
}

function chimney(x, z, y, h = 0.05) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.022, h, 0.022), std('#6b4a3a'));
  m.position.set(x, y + h / 2, z);
  return m;
}

// Schild vorne und hinten (Vorder-/Rückseite der Box zeigen zur Straße bzw. zum Rand)
function sign(text, bg, w, h, y, d) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: signTex(text, bg), emissive: '#ffffff', emissiveMap: signTex(text, bg), emissiveIntensity: 0.15 });
  [1, -1].forEach((s) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    p.position.set(0, y, s * (d / 2 + 0.003));
    if (s < 0) p.rotation.y = Math.PI;
    p.userData.beacon = true;
    g.add(p);
  });
  return g;
}

function finish(g) {
  g.traverse((o) => { if (o.isMesh && !o.userData.beacon) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ---------- Häuser ----------
export function makeHouse(group) {
  const st = STYLES[group] || STYLES.brown;
  const g = new THREE.Group();
  const w = 0.16; const d = 0.14;
  const h = st.tall ? 0.22 : 0.13;
  g.add(body(w, h, d, st, 2, st.tall ? 3 : 2));
  if (st.roof === 'flat') {
    g.add(roof('flat', w, d, 0, st.roofColor, h));
    if (st.tex === 'glass') {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, 0.03, d * 0.6), std('#f4f6f7'));
      cap.position.set(-w * 0.18, h + 0.029, 0); g.add(cap);
    }
  } else {
    g.add(roof(st.roof, w, d, st.roof === 'gable' ? 0.075 : 0.07, st.roofColor, h));
    if (st.tex === 'brick' || st.tex === 'slate') g.add(chimney(w * 0.28, -d * 0.12, h + 0.02));
  }
  return finish(g);
}

// ---------- Hotels / Wahrzeichen ----------
function rathaus() {
  const st = { tex: 'plaster', wall: '#efe4cc' };
  const g = new THREE.Group();
  g.add(body(0.42, 0.17, 0.22, st, 6, 2));
  g.add(roof('hip', 0.42, 0.22, 0.07, '#4d5a63', 0.17));
  // Turm mit Uhr
  const tw = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.1), std('#e6d9bd'));
  tw.position.set(0, 0.17 + 0.1, 0); g.add(tw);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.12, 4), std('#4f8f7a', { metalness: 0.3 }));
  cap.rotation.y = Math.PI / 4; cap.position.set(0, 0.37 + 0.06, 0); g.add(cap);
  const clockMat = new THREE.MeshStandardMaterial({ map: clockTex(), emissive: '#fff2c8', emissiveIntensity: 0, transparent: true });
  [1, -1].forEach((s) => {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), clockMat);
    c.position.set(0, 0.32, s * 0.0515); if (s < 0) c.rotation.y = Math.PI;
    c.userData.beacon = true; g.add(c);
  });
  return g;
}

function phaenomenta() {
  const g = new THREE.Group();
  g.add(body(0.3, 0.11, 0.2, { tex: 'glass', wall: '#eef2f5' }, 4, 1));
  g.add(roof('flat', 0.3, 0.2, 0, '#9aa5ae', 0.11));
  // Schlanker Turm
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.52, 10), std('#f1f1ee', { metalness: 0.2 }));
  tower.position.set(0.1, 0.26, 0); g.add(tower);
  for (let i = 1; i <= 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 16), std('#d32f2f'));
    ring.rotation.x = Math.PI / 2; ring.position.set(0.1, 0.12 + i * 0.12, 0); g.add(ring);
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshStandardMaterial({ color: '#ff5252', emissive: '#ff1744', emissiveIntensity: 0.3 }));
  light.position.set(0.1, 0.535, 0); light.userData.beacon = true; g.add(light);
  return g;
}

function sternCenter() {
  const g = new THREE.Group();
  g.add(body(0.44, 0.12, 0.24, { tex: 'glass', wall: '#dfe5ea' }, 6, 1));
  g.add(roof('flat', 0.44, 0.24, 0, '#8d98a1', 0.12));
  // Stern auf dem Dach
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.022 : 0.055; const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, -Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, -Math.sin(a) * r);
  }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }),
    new THREE.MeshStandardMaterial({ color: '#ffc928', emissive: '#ffb300', emissiveIntensity: 0.3, metalness: 0.3 }));
  star.position.set(0, 0.134 + 0.055, -0.006); star.userData.beacon = true; g.add(star);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.03, 0.01), std('#777'));
  post.position.set(0, 0.149, 0); g.add(post);
  return g;
}

// Nattenberg-Stadion: Tribünen um ein Spielfeld, Flutlichtmasten
function stadion() {
  const g = new THREE.Group();
  const W = 0.42; const D = 0.24;
  const pitch = new THREE.Mesh(new THREE.BoxGeometry(W - 0.08, 0.008, D - 0.08), std('#3f9b4a'));
  pitch.position.y = 0.004; g.add(pitch);
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.009, D - 0.1), std('#f4f4f4'));
  line.position.y = 0.005; g.add(line);
  // Tribünen (schräg ansteigend)
  const stand = (w, d, x, z, ry) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.lineTo(d, 0); s.lineTo(d, 0.07); s.lineTo(0, 0.02); s.lineTo(0, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
    geo.translate(0, 0, -w / 2);
    const m = new THREE.Mesh(geo, std('#c9ccd1'));
    m.rotation.y = ry; m.position.set(x, 0, z); g.add(m);
    const seats = new THREE.Mesh(new THREE.BoxGeometry(d * 0.9, 0.004, w * 0.96), std('#c62828'));
    seats.position.set(0, 0.046, 0); seats.rotation.z = Math.atan2(0.05, d);
    const pivot = new THREE.Group(); pivot.add(seats); seats.position.x = d / 2;
    pivot.rotation.y = ry; pivot.position.set(x, 0, z); g.add(pivot);
  };
  stand(W - 0.08, 0.04, 0, -(D / 2 - 0.04), Math.PI / 2);
  stand(W - 0.08, 0.04, 0, D / 2 - 0.04, -Math.PI / 2);
  stand(D - 0.08, 0.04, -(W / 2 - 0.04), 0, Math.PI);
  stand(D - 0.08, 0.04, W / 2 - 0.04, 0, 0);
  // Flutlicht
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.26, 6), std('#8a9097', { metalness: 0.5 }));
    mast.position.set(sx * (W / 2 - 0.01), 0.13, sz * (D / 2 - 0.01)); g.add(mast);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.008),
      new THREE.MeshStandardMaterial({ color: '#fffbe6', emissive: '#fff4c2', emissiveIntensity: 0.2 }));
    lamp.position.set(sx * (W / 2 - 0.01), 0.27, sz * (D / 2 - 0.01));
    lamp.lookAt(0, 0, 0); lamp.userData.beacon = true; g.add(lamp);
  });
  return g;
}

// Klinikum Hellersen: weißer Bettenturm, rotes Kreuz, Hubschrauberlandeplatz
function klinikum() {
  const g = new THREE.Group();
  g.add(body(0.4, 0.09, 0.22, { tex: 'glass', wall: '#f2f4f5' }, 6, 1));
  g.add(roof('flat', 0.4, 0.22, 0, '#b8bec4', 0.09));
  const tower = body(0.18, 0.24, 0.16, { tex: 'city', wall: '#f5f6f7' }, 3, 5, 0.09);
  tower.position.x = 0.08; g.add(tower);
  const tr = roof('flat', 0.18, 0.16, 0, '#9aa3ab', 0.33);
  tr.position.x = 0.08; g.add(tr);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.006, 20), std('#37474f'));
  pad.position.set(0.08, 0.336, 0); g.add(pad);
  const hTex = signTex('H', '#37474f');
  const h = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.MeshStandardMaterial({ map: hTex, transparent: true }));
  h.rotation.x = -Math.PI / 2; h.position.set(0.08, 0.34, 0); g.add(h);
  // Rotes Kreuz (leuchtet nachts)
  const crossMat = new THREE.MeshStandardMaterial({ color: '#e53935', emissive: '#ff1744', emissiveIntensity: 0.25 });
  [1, -1].forEach((s) => {
    const c = new THREE.Group();
    c.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.016, 0.004), crossMat));
    c.add(new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.05, 0.004), crossMat));
    c.position.set(-0.08, 0.06, s * 0.112);
    c.children.forEach((m) => { m.userData.beacon = true; });
    g.add(c);
  });
  return g;
}

// Christuskirche: Kirchenschiff mit Satteldach und spitzem Turm
function kirche() {
  const g = new THREE.Group();
  const nave = body(0.28, 0.12, 0.15, { tex: 'brick', wall: '#b5654a' }, 4, 1);
  nave.position.x = -0.05; g.add(nave);
  const r = roof('gable', 0.28, 0.15, 0.09, '#4a525a', 0.12);
  r.position.x = -0.05; g.add(r);
  const tw = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.26, 0.09), std('#a85b42'));
  tw.position.set(0.14, 0.13, 0); g.add(tw);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.2, 4), std('#3f6f61', { metalness: 0.3 }));
  spire.rotation.y = Math.PI / 4; spire.position.set(0.14, 0.36, 0); g.add(spire);
  const cross = new THREE.Group();
  cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.004), std('#d4af37', { metalness: 0.6 })));
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.004, 0.004), std('#d4af37', { metalness: 0.6 }));
  arm.position.y = 0.008; cross.add(arm);
  cross.position.set(0.14, 0.485, 0); g.add(cross);
  // Rosette (leuchtet nachts)
  const rose = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), new THREE.MeshStandardMaterial({ color: '#5c6bc0', emissive: '#ffcc80', emissiveIntensity: 0 }));
  [1, -1].forEach((s) => {
    const m = rose.clone(); m.position.set(0.14, 0.19, s * 0.0465); if (s < 0) m.rotation.y = Math.PI;
    m.userData.beacon = true; g.add(m);
  });
  return g;
}

function kulturhaus() {
  const g = new THREE.Group();
  g.add(body(0.4, 0.12, 0.22, { tex: 'glass', wall: '#e3e0d8' }, 5, 1));
  g.add(roof('flat', 0.4, 0.22, 0, '#8f8a80', 0.12));
  // Bühnenturm
  const fly = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.15), std('#b9b2a5'));
  fly.position.set(0.08, 0.12 + 0.055, 0); g.add(fly);
  // Vordach
  const can = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.01, 0.05), std('#c62828'));
  can.position.set(-0.04, 0.07, 0.135); g.add(can);
  return g;
}

function genericHotel(group) {
  const st = STYLES[group] || STYLES.brown;
  const g = new THREE.Group();
  const w = 0.42; const d = 0.24;
  const h = st.tall ? 0.28 : 0.2;
  g.add(body(w, h, d, st, 6, st.tall ? 4 : 3));
  if (st.roof === 'flat') g.add(roof('flat', w, d, 0, st.roofColor, h));
  else g.add(roof(st.roof, w, d, st.roof === 'gable' ? 0.1 : 0.09, st.roofColor, h));
  g.add(sign('HOTEL', '#c62828', 0.16, 0.04, h * 0.72, d));
  return g;
}

// Statt Hotels: Wahrzeichen auf den passenden Feldern
const LANDMARKS = {
  6: kulturhaus,   // Parktheater (Bühnenturm, rotes Vordach)
  14: kirche,      // Christuskirche
  31: stadion,     // Nattenberg-Stadion
  32: klinikum,    // Klinikum Hellersen
  34: phaenomenta, // Phänomenta
  37: rathaus,     // Rathausplatz
  39: sternCenter, // Stern-Center
};

export function makeHotel(idx, group) {
  return finish(LANDMARKS[idx] ? LANDMARKS[idx]() : genericHotel(group));
}

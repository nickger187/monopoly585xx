// Spielfiguren: Lüdenscheider Originale, prozedural gebaut (keine Modelldateien).
// Jede Figur wird in der Farbe ihres Spielers eingefärbt (Hauptfarbe + dunklere/hellere Töne für Details).
// Rückgabe: { root, top } – top dreht sich langsam (wie eine Figur auf dem Drehteller).
import * as THREE from 'three';

function palette(color) {
  const base = new THREE.Color(color);
  const white = new THREE.Color('#ffffff');
  const dark = base.clone().multiplyScalar(0.45);
  const light = base.clone().lerp(white, 0.5);
  const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.45, roughness: 0.38, ...o });
  return {
    base, dark, light,
    main: std(base),
    darkM: std(dark),
    lightM: std(light),
    matte: std(base, { metalness: 0.1, roughness: 0.7 }),
    black: std('#1b1b1b', { metalness: 0.2, roughness: 0.5 }),
  };
}

// kleine Bauhelfer
function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (parent) parent.add(m);
  return m;
}
const sphere = (r, mat, x, y, z, p, sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, 18, 14), mat, x, y, z, p);
  m.scale.set(sx, sy, sz);
  return m;
};
const cyl = (rt, rb, h, mat, x, y, z, p, seg = 16) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, p);
const box = (w, h, d, mat, x, y, z, p) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, p);
// Zylinder zwischen zwei Punkten (für Arme, Beine, Streben)
function limb(a, b, r, mat, p, rEnd = r) {
  const va = new THREE.Vector3(...a); const vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rEnd, r, len, 12), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  p.add(m);
  return m;
}

// ---------- Onkel Willi: Mann mit langem Mantel, Hut und Zigarre (Bronze am Sternplatz) ----------
function willi(P) {
  const g = new THREE.Group();
  // Beine und Schuhe
  [-1, 1].forEach((s) => {
    cyl(0.019, 0.02, 0.09, P.darkM, s * 0.026, 0.085, 0, g);
    box(0.034, 0.022, 0.06, P.black, s * 0.026, 0.051, 0.012, g);
  });
  // langer Mantel bis übers Knie: weich gerundeter Umriss mit gemütlichem Bauch
  const coatProf = [[0, 0.118], [0.082, 0.118], [0.084, 0.125], [0.078, 0.16], [0.074, 0.2], [0.076, 0.24], [0.073, 0.28],
    [0.066, 0.31], [0.058, 0.33], [0.04, 0.35], [0.024, 0.36], [0, 0.362]].map(([x, y]) => new THREE.Vector2(x, y));
  const coat = mesh(new THREE.LatheGeometry(coatProf, 28), P.main, 0, 0, 0, g);
  coat.scale.set(1.08, 1, 0.82);
  sphere(0.056, P.main, 0, 0.24, 0.016, g, 1.05, 1.2, 0.95); // Bauch
  // Mantelschlitz/Knopfleiste und Revers
  box(0.004, 0.2, 0.004, P.darkM, 0.012, 0.22, 0.064, g).rotation.x = -0.05;
  for (let k = 0; k < 3; k++) sphere(0.0065, P.darkM, 0.024, 0.2 + k * 0.035, 0.068 - (k === 2 ? 0.004 : 0), g);
  [-1, 1].forEach((s) => {
    const lapel = box(0.016, 0.05, 0.004, P.darkM, s * 0.017, 0.318, 0.05, g);
    lapel.rotation.set(0.5, 0, s * 0.4);
  });
  // Schultern
  sphere(0.06, P.main, 0, 0.33, 0, g, 1.18, 0.45, 0.8);
  cyl(0.026, 0.034, 0.03, P.darkM, 0, 0.362, 0, g); // Schal/Kragen
  // linker Arm hängt locker herab, Hand in der Manteltasche
  limb([-0.07, 0.335, 0], [-0.082, 0.2, 0.012], 0.019, P.main, g, 0.017);
  sphere(0.019, P.lightM, -0.083, 0.19, 0.014, g);
  // rechter Arm angewinkelt, die Zigarre in der Hand
  limb([0.07, 0.335, 0], [0.078, 0.255, 0.01], 0.019, P.main, g, 0.017);
  limb([0.078, 0.255, 0.01], [0.072, 0.262, 0.085], 0.017, P.main, g, 0.016);
  sphere(0.018, P.lightM, 0.072, 0.264, 0.098, g);
  const cigar = cyl(0.0065, 0.0065, 0.055, P.black, 0.094, 0.27, 0.104, g, 8);
  cigar.rotation.z = Math.PI / 2 - 0.25;
  const ember = sphere(0.0075, new THREE.MeshStandardMaterial({ color: '#ff6d00', emissive: '#ff3d00', emissiveIntensity: 1.2 }), 0.12, 0.277, 0.104, g);
  ember.userData.beacon = true;
  // Kopf mit Nase und Ohren
  sphere(0.046, P.lightM, 0, 0.408, 0.004, g);
  sphere(0.011, P.lightM, 0, 0.402, 0.05, g);
  [-1, 1].forEach((s) => sphere(0.011, P.lightM, s * 0.045, 0.405, 0, g, 0.6, 1, 1));
  // Hut: breite Krempe, Hutband, Kopf mit Delle
  cyl(0.072, 0.072, 0.008, P.darkM, 0, 0.44, 0, g, 24);
  cyl(0.043, 0.047, 0.052, P.darkM, 0, 0.468, 0, g, 20);
  cyl(0.048, 0.048, 0.012, P.black, 0, 0.449, 0, g, 20);
  const dent = box(0.008, 0.012, 0.06, P.black, 0, 0.494, 0, g);
  dent.scale.y = 0.6;
  return g;
}

// ---------- Hund Felix: sitzender Hund, treuer Begleiter von Onkel Willi ----------
function felix(P) {
  const g = new THREE.Group();
  // Hinterteil und Brust (sitzend, Oberkörper aufgerichtet)
  sphere(0.088, P.main, 0, 0.12, -0.035, g, 0.9, 0.95, 1.05);
  const chest = sphere(0.068, P.main, 0, 0.205, 0.028, g, 0.88, 1.35, 0.85);
  chest.rotation.x = -0.25;
  // angewinkelte Hinterläufe
  [-1, 1].forEach((s) => {
    sphere(0.05, P.main, s * 0.066, 0.095, -0.01, g, 0.55, 0.95, 1.25);
    sphere(0.022, P.darkM, s * 0.06, 0.054, 0.06, g, 1, 0.7, 1.6);
    // Vorderläufe, gerade nach unten
    limb([s * 0.034, 0.2, 0.06], [s * 0.034, 0.06, 0.08], 0.019, P.main, g, 0.016);
    sphere(0.021, P.darkM, s * 0.034, 0.054, 0.09, g, 1, 0.7, 1.3);
  });
  // Hals mit Halsband
  limb([0, 0.25, 0.04], [0, 0.32, 0.068], 0.04, P.main, g, 0.036);
  const collar = mesh(new THREE.TorusGeometry(0.04, 0.008, 8, 20), P.darkM, 0, 0.275, 0.05, g);
  collar.rotation.x = Math.PI / 2 - 0.35;
  sphere(0.01, P.lightM, 0, 0.26, 0.09, g); // Marke
  // Kopf, Schnauze, Nase
  sphere(0.056, P.main, 0, 0.35, 0.07, g, 1, 0.95, 1.05);
  limb([0, 0.338, 0.1], [0, 0.33, 0.158], 0.033, P.main, g, 0.026);
  sphere(0.014, P.black, 0, 0.338, 0.162, g, 1.2, 0.9, 1);
  sphere(0.02, P.lightM, 0, 0.318, 0.14, g, 1.1, 0.6, 1.2); // helle Lefzen
  // Augen
  [-1, 1].forEach((s) => sphere(0.008, P.black, s * 0.024, 0.365, 0.118, g));
  // Schlappohren
  [-1, 1].forEach((s) => {
    const ear = box(0.022, 0.07, 0.04, P.darkM, s * 0.054, 0.335, 0.06, g);
    ear.rotation.z = s * 0.28;
  });
  // Schwanz liegt um die Pfoten
  const tail = mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 20, Math.PI * 0.75), P.main, 0.0, 0.05, -0.02, g);
  tail.rotation.x = Math.PI / 2;
  tail.rotation.z = Math.PI * 0.95;
  return g;
}

// ---------- Phänomenta-Turm: schlanker Turm über dem flachen Glasbau ----------
function turm(P) {
  const g = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({ color: P.light, metalness: 0.6, roughness: 0.15, emissive: P.base, emissiveIntensity: 0.12 });
  // flacher Ausstellungsbau
  box(0.28, 0.06, 0.15, glass, -0.02, 0.07, 0, g);
  box(0.29, 0.012, 0.16, P.darkM, -0.02, 0.106, 0, g);
  for (let k = 0; k < 6; k++) box(0.006, 0.06, 0.152, P.darkM, -0.15 + k * 0.05, 0.07, 0, g); // Fassadenstreben
  // Turmschaft, leicht verjüngt
  cyl(0.032, 0.046, 0.36, P.main, 0.07, 0.29, 0, g, 18);
  // Ringe / Plattformen
  for (let k = 0; k < 4; k++) {
    const ring = mesh(new THREE.TorusGeometry(0.043 - k * 0.003, 0.008, 8, 22), P.lightM, 0.07, 0.17 + k * 0.08, 0, g);
    ring.rotation.x = Math.PI / 2;
  }
  // Glaskanzel mit Foucault-Pendel, Kuppel, Antenne
  cyl(0.046, 0.04, 0.05, glass, 0.07, 0.495, 0, g, 18);
  cyl(0.004, 0.004, 0.045, P.black, 0.07, 0.5, 0, g, 6);
  sphere(0.012, P.darkM, 0.07, 0.478, 0, g);
  const cap = mesh(new THREE.ConeGeometry(0.05, 0.035, 18), P.main, 0.07, 0.537, 0, g);
  cap.castShadow = true;
  cyl(0.0035, 0.005, 0.1, P.darkM, 0.07, 0.6, 0, g, 6);
  const light = sphere(0.011, new THREE.MeshStandardMaterial({ color: '#ff5252', emissive: '#ff1744', emissiveIntensity: 0.8 }), 0.07, 0.655, 0, g);
  light.userData.beacon = true;
  return g;
}

// ---------- Glühbirne: Lüdenscheid, Stadt des Lichts ----------
function birne(P) {
  const g = new THREE.Group();
  // Schraubsockel mit Gewinde
  const metal = new THREE.MeshStandardMaterial({ color: P.dark.clone().lerp(new THREE.Color('#9e9e9e'), 0.5), metalness: 0.9, roughness: 0.25 });
  cyl(0.03, 0.04, 0.025, P.black, 0, 0.055, 0, g, 18);
  cyl(0.056, 0.05, 0.1, metal, 0, 0.115, 0, g, 22);
  for (let k = 0; k < 4; k++) {
    const t = mesh(new THREE.TorusGeometry(0.056, 0.008, 8, 24), metal, 0, 0.083 + k * 0.022, 0, g);
    t.rotation.x = Math.PI / 2;
  }
  // Glaskolben
  const prof = [[0.05, 0.165], [0.052, 0.19], [0.068, 0.23], [0.1, 0.29], [0.122, 0.35], [0.124, 0.39], [0.112, 0.44], [0.085, 0.48], [0.045, 0.505], [0, 0.512]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const glass = new THREE.MeshStandardMaterial({
    color: P.base, transparent: true, opacity: 0.5, roughness: 0.08, metalness: 0.1,
    emissive: P.base, emissiveIntensity: 0.35, depthWrite: false,
  });
  const bulb = mesh(new THREE.LatheGeometry(prof, 32), glass, 0, 0, 0, g);
  bulb.castShadow = false;
  bulb.userData.noShadow = true;
  // Glasfuß, Haltedrähte und leuchtende Glühwendel
  cyl(0.012, 0.022, 0.12, P.lightM, 0, 0.225, 0, g, 10);
  const wire = new THREE.MeshStandardMaterial({ color: '#666', metalness: 0.8, roughness: 0.3 });
  limb([-0.006, 0.27, 0], [-0.04, 0.34, 0], 0.0025, wire, g);
  limb([0.006, 0.27, 0], [0.04, 0.34, 0], 0.0025, wire, g);
  const pts = [];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40;
    pts.push(new THREE.Vector3(-0.04 + t * 0.08, 0.34 + Math.sin(t * Math.PI) * 0.018, Math.sin(t * Math.PI * 12) * 0.008));
  }
  const fil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.004, 6, false),
    new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcc66', emissiveIntensity: 2 }));
  fil.userData.beacon = true;
  g.add(fil);
  return g;
}

// ---------- Rahmedetalbrücke: Stahlbalken auf hohen Doppelpfeilern über dem Tal ----------
function bruecke(P) {
  const g = new THREE.Group();
  const Lh = 0.21; // halbe Länge
  const deckY = 0.27;
  // Talboden: V-förmiges Tal (Rahmede), an den Enden bis fast unter die Fahrbahn
  const ground = (x) => 0.04 + Math.pow(Math.abs(x) / Lh, 2.2) * (deckY - 0.075);
  const sh = new THREE.Shape();
  sh.moveTo(-Lh, 0);
  for (let k = 0; k <= 24; k++) { const x = -Lh + (k / 24) * Lh * 2; sh.lineTo(x, ground(x) - 0.04 + 0.012); }
  sh.lineTo(Lh, 0); sh.lineTo(-Lh, 0);
  const valley = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  valley.translate(0, 0, -0.05);
  mesh(valley, P.matte, 0, 0.04, 0, g);
  // Bach im Talgrund
  box(0.05, 0.004, 0.104, P.lightM, 0, 0.054, 0, g);
  // Fahrbahnplatte mit Mittelstreifen und Geländer
  box(Lh * 2 + 0.03, 0.016, 0.11, P.lightM, 0, deckY + 0.04, 0, g);
  box(Lh * 2 + 0.03, 0.017, 0.006, P.darkM, 0, deckY + 0.041, 0, g);
  [-1, 1].forEach((s) => box(Lh * 2 + 0.03, 0.012, 0.004, P.darkM, 0, deckY + 0.054, s * 0.053, g));
  // zwei Stahl-Hauptträger und Querverbände
  [-1, 1].forEach((s) => box(Lh * 2 + 0.03, 0.04, 0.012, P.main, 0, deckY + 0.012, s * 0.034, g));
  for (let k = -8; k <= 8; k++) box(0.005, 0.03, 0.068, P.darkM, k * 0.028, deckY + 0.014, 0, g);
  // hohe Doppelpfeiler (Hohlpfeiler aus Beton), in Talmitte am höchsten
  [-0.155, -0.08, 0, 0.08, 0.155].forEach((x) => {
    const y0 = ground(x) + 0.004;
    const h = deckY - 0.006 - y0;
    [-1, 1].forEach((s) => {
      const pier = box(0.016, h, 0.014, P.main, x, y0 + h / 2, s * 0.024, g);
      pier.scale.x = 1;
    });
    box(0.024, 0.012, 0.074, P.darkM, x, deckY - 0.012, 0, g); // Pfeilerkopf
    box(0.012, 0.006, 0.05, P.darkM, x, y0 + h * 0.55, 0, g); // Querriegel
  });
  // ein Lkw auf der A45
  box(0.05, 0.024, 0.026, P.darkM, -0.04, deckY + 0.06, -0.022, g);
  box(0.018, 0.02, 0.026, P.black, -0.005, deckY + 0.058, -0.022, g);
  box(0.04, 0.018, 0.024, P.lightM, 0.08, deckY + 0.057, 0.022, g);
  g.scale.setScalar(0.92);
  return g;
}

// ---------- Herr Müller-Lüdenscheid in der Badewanne (mit Quietscheente) ----------
function bad(P) {
  const g = new THREE.Group();
  const LX = 1.5; const LZ = 0.85; // ovale Wanne
  const prof = [[0, 0], [0.085, 0], [0.104, 0.02], [0.112, 0.09], [0.12, 0.125], [0.104, 0.125], [0.098, 0.035], [0, 0.03]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const tub = mesh(new THREE.LatheGeometry(prof, 32), P.main, 0, 0.075, 0, g);
  tub.material = P.main.clone(); tub.material.side = THREE.DoubleSide;
  tub.scale.set(LX, 1, LZ);
  const rim = mesh(new THREE.TorusGeometry(0.112, 0.009, 8, 32), P.lightM, 0, 0.2, 0, g);
  rim.rotation.x = Math.PI / 2; rim.scale.set(LX, LZ, 1);
  // Löwenfüße
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sz]) => {
    sphere(0.02, P.darkM, sx * 0.12, 0.062, sz * 0.055, g, 1, 1.2, 1);
    sphere(0.013, P.darkM, sx * 0.13, 0.048, sz * 0.062, g, 1.4, 0.7, 1.2);
  });
  // Wasser (mit Schaum)
  const water = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.006, 32), new THREE.MeshStandardMaterial({ color: P.light, transparent: true, opacity: 0.75, roughness: 0.1 }), 0, 0.182, 0, g);
  water.scale.set(LX, 1, LZ);
  for (let k = 0; k < 7; k++) sphere(0.016 + (k % 3) * 0.004, P.lightM, -0.03 + Math.cos(k * 1.7) * 0.07, 0.186, Math.sin(k * 2.3) * 0.045, g, 1, 0.5, 1);
  // Herr Müller-Lüdenscheid: lehnt am Kopfende, Blick zur Ente
  sphere(0.052, P.lightM, -0.075, 0.19, 0, g, 0.75, 0.55, 1.25); // Schultern
  sphere(0.042, P.lightM, -0.098, 0.252, 0, g); // Kopf (Halbglatze)
  sphere(0.01, P.lightM, -0.058, 0.248, 0, g); // Nase
  // Haarkranz und Schnurrbart
  // Haarkranz: halber Ring auf Ohrhöhe um den Hinterkopf
  const hairG = new THREE.Group();
  hairG.position.set(-0.098, 0.25, 0);
  hairG.rotation.y = -Math.PI / 2;
  const hair = mesh(new THREE.TorusGeometry(0.04, 0.011, 8, 20, Math.PI), P.darkM, 0, 0, 0, hairG);
  hair.rotation.x = Math.PI / 2;
  g.add(hairG);
  box(0.006, 0.006, 0.026, P.darkM, -0.06, 0.236, 0, g);
  // Brille
  [-1, 1].forEach((s) => {
    const lens = mesh(new THREE.TorusGeometry(0.011, 0.0025, 6, 14), P.black, -0.062, 0.262, s * 0.016, g);
    lens.rotation.y = Math.PI / 2;
  });
  // Arme lässig auf dem Wannenrand
  [-1, 1].forEach((s) => {
    limb([-0.09, 0.2, s * 0.05], [-0.02, 0.205, s * 0.088], 0.014, P.lightM, g);
    sphere(0.015, P.lightM, -0.01, 0.207, s * 0.09, g);
  });
  // Quietscheente
  const duck = new THREE.Group();
  const duckMat = new THREE.MeshStandardMaterial({ color: P.light.clone().lerp(new THREE.Color('#ffe14d'), 0.35), metalness: 0.1, roughness: 0.45 });
  sphere(0.03, duckMat, 0, 0, 0, duck, 1.3, 0.8, 1);
  sphere(0.019, duckMat, 0.022, 0.03, 0, duck);
  const beak = mesh(new THREE.ConeGeometry(0.008, 0.02, 8), new THREE.MeshStandardMaterial({ color: '#ff8f00', roughness: 0.5 }), 0.045, 0.027, 0, duck);
  beak.rotation.z = -Math.PI / 2;
  [-1, 1].forEach((s) => sphere(0.004, P.black, 0.035, 0.036, s * 0.009, duck));
  const tailD = mesh(new THREE.ConeGeometry(0.01, 0.022, 8), duckMat, -0.04, 0.012, 0, duck);
  tailD.rotation.z = Math.PI / 2 + 0.6;
  duck.position.set(0.07, 0.198, -0.01);
  duck.rotation.y = Math.PI; // schaut Herrn Müller-Lüdenscheid an
  g.add(duck);
  // Wasserhahn am Fußende
  limb([0.17, 0.12, 0], [0.17, 0.235, 0], 0.007, P.darkM, g);
  limb([0.17, 0.235, 0], [0.145, 0.225, 0], 0.006, P.darkM, g);
  return g;
}

const BUILDERS = { willi, felix, turm, birne, bruecke, bad };

export function hasFigure(id) { return !!BUILDERS[id]; }

// Komplette Spielfigur: runder Sockel in Spielerfarbe + Figur
export function makeFigure(id, color) {
  const P = palette(color);
  const root = new THREE.Group();
  const pts = [[0, 0], [0.19, 0], [0.2, 0.02], [0.185, 0.04], [0, 0.04]].map(([x, y]) => new THREE.Vector2(x, y));
  root.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 36), P.darkM));
  const top = BUILDERS[id](P);
  root.add(top);
  root.userData.top = top;
  root.traverse((o) => {
    if (o.isMesh) { o.castShadow = !o.userData.noShadow; o.receiveShadow = true; }
  });
  root.scale.setScalar(1.15);
  return root;
}

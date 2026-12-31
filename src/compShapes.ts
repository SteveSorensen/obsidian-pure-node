import type { ShapeRenderSpec } from "./shapes";

/**
 * Maps a coordinate from a 220x140 (or custom) reference artboard centered at (vbW/2, vbH/2)
 * into a PureNode shape box centered at (0, 0) with width `w` and height `h`.
 */
function makeMapper(w: number, h: number, vbW = 220, vbH = 140) {
  const sx = w / vbW;
  const sy = h / vbH;
  const s = Math.min(sx, sy);
  const cx = vbW / 2;
  const cy = vbH / 2;
  return {
    sx,
    sy,
    s,
    x: (vx: number) => (vx - cx) * sx,
    y: (vy: number) => (vy - cy) * sy,
    p: (vx: number, vy: number) => `${((vx - cx) * sx).toFixed(2)} ${((vy - cy) * sy).toFixed(2)}`,
    u: (vx: number, vy: number) => `${((vx - cx) * s).toFixed(2)} ${((vy - cy) * s).toFixed(2)}`,
    ux: (vx: number) => (vx - cx) * s,
    uy: (vy: number) => (vy - cy) * s
  };
}

function circleD(cx: number, cy: number, r: number): string {
  const rr = r.toFixed(2);
  const x0 = (cx - r).toFixed(2);
  const x1 = (cx + r).toFixed(2);
  const y = cy.toFixed(2);
  return `M ${x0} ${y} A ${rr} ${rr} 0 1 0 ${x1} ${y} A ${rr} ${rr} 0 1 0 ${x0} ${y} Z`;
}

function ellipseD(cx: number, cy: number, rx: number, ry: number, rotDeg = 0): string {
  if (Math.abs(rotDeg) < 0.01) {
    const x0 = (cx - rx).toFixed(2);
    const x1 = (cx + rx).toFixed(2);
    const y = cy.toFixed(2);
    return `M ${x0} ${y} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${x1} ${y} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${x0} ${y} Z`;
  }
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const steps = 36;
  const pts: string[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    const px = cx + lx * cos - ly * sin;
    const py = cy + lx * sin + ly * cos;
    pts.push(`${i === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

function roundedRectD(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  return [
    `M ${(x + rad).toFixed(2)} ${y.toFixed(2)}`,
    `L ${(x + w - rad).toFixed(2)} ${y.toFixed(2)}`,
    `Q ${(x + w).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + rad).toFixed(2)}`,
    `L ${(x + w).toFixed(2)} ${(y + h - rad).toFixed(2)}`,
    `Q ${(x + w).toFixed(2)} ${(y + h).toFixed(2)} ${(x + w - rad).toFixed(2)} ${(y + h).toFixed(2)}`,
    `L ${(x + rad).toFixed(2)} ${(y + h).toFixed(2)}`,
    `Q ${x.toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y + h - rad).toFixed(2)}`,
    `L ${x.toFixed(2)} ${(y + rad).toFixed(2)}`,
    `Q ${x.toFixed(2)} ${y.toFixed(2)} ${(x + rad).toFixed(2)} ${y.toFixed(2)}`,
    "Z"
  ].join(" ");
}

function miniStarD(cx: number, cy: number, r: number): string {
  const inner = r * 0.42;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${i === 0 ? "M" : "L"} ${(cx + Math.cos(a) * rad).toFixed(2)} ${(cy + Math.sin(a) * rad).toFixed(2)}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

function novaCoronaD(cx: number, cy: number, innerR: number, outerR: number, longR: number): string {
  const spikes = 24;
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / spikes;
    let r: number;
    if (i % 2 === 0) {
      const peakIdx = i / 2;
      r = peakIdx % 3 === 0 ? longR : outerR;
    } else {
      r = innerR;
    }
    pts.push(`${i === 0 ? "M" : "L"} ${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

// ═══════════════════════════════════════════════════════════════════════════
// SUN & STARS FAMILY (10)
// ═══════════════════════════════════════════════════════════════════════════

/** 1. Bold Ray Sun — 12 thick round-capped pill rays */
export function buildBoldRaySunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.56;
  const rStart = outerR * 0.72;
  const rEnd = outerR * 0.96;
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 12;
    rays.push(
      `M ${(Math.cos(a) * rStart).toFixed(2)} ${(Math.sin(a) * rStart).toFixed(2)} L ${(Math.cos(a) * rEnd).toFixed(2)} ${(Math.sin(a) * rEnd).toFixed(2)}`
    );
  }
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [{ d: rays.join(" "), kind: "stroke", strokeWidthScale: 2.2 }]
  };
}

/** 2. Flame Crown Sun — 12 lush sculpted S-curved flames */
export function buildFlameCrownSunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.54;
  const r0 = outerR * 0.61;
  const rMid1 = outerR * 0.76;
  const rMid2 = outerR * 0.88;
  const rTip = outerR * 0.99;
  const pt = (ang: number, rad: number) => `${(Math.cos(ang) * rad).toFixed(2)} ${(Math.sin(ang) * rad).toFixed(2)}`;
  const flames: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 12;
    flames.push(
      `M ${pt(a - 0.21, r0)} C ${pt(a - 0.24, rMid1)} ${pt(a + 0.08, rMid2)} ${pt(a - 0.02, rTip)} C ${pt(a + 0.16, rMid2)} ${pt(a + 0.02, rMid1)} ${pt(a + 0.21, r0)} A ${r0.toFixed(2)} ${r0.toFixed(2)} 0 0 0 ${pt(a - 0.21, r0)} Z`
    );
  }
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [{ d: flames.join(" "), kind: "fill" }]
  };
}

/** 3. Solar Flare — 12 long sweeping flames + 12 secondary licks */
export function buildSolarFlareSunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.54;
  const pt = (ang: number, rad: number) => `${(Math.cos(ang) * rad).toFixed(2)} ${(Math.sin(ang) * rad).toFixed(2)}`;
  const flames: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 12;
    flames.push(
      `M ${pt(a - 0.17, discR)} C ${pt(a - 0.22, outerR * 0.72)} ${pt(a + 0.1, outerR * 0.87)} ${pt(a - 0.05, outerR)} C ${pt(a + 0.16, outerR * 0.84)} ${pt(a - 0.02, outerR * 0.69)} ${pt(a + 0.15, discR)} Z`
    );
    const b = a + Math.PI / 12;
    flames.push(
      `M ${pt(b - 0.08, discR)} Q ${pt(b - 0.09, outerR * 0.68)} ${pt(b + 0.05, outerR * 0.77)} Q ${pt(b + 0.02, outerR * 0.66)} ${pt(b + 0.08, discR)} Z`
    );
  }
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [{ d: flames.join(" "), kind: "fill", behind: true }]
  };
}

/** 4. Nova Starburst — continuous 24-peak jagged outline corona */
export function buildNovaSunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.52;
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [
      {
        d: novaCoronaD(0, 0, outerR * 0.62, outerR * 0.8, outerR * 0.99),
        kind: "stroke",
        strokeWidthScale: 0.88
      }
    ]
  };
}

/** 5. Sharp Corona — 12 dramatic spikes with smooth U-valleys */
export function buildSharpCoronaSunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.49;
  const rVal = outerR * 0.59;
  const rTip = outerR * 0.99;
  const pt = (ang: number, rad: number) => `${(Math.cos(ang) * rad).toFixed(2)} ${(Math.sin(ang) * rad).toFixed(2)}`;
  const segs: string[] = [];
  for (let i = 0; i < 12; i++) {
    const aTip = -Math.PI / 2 + (i * Math.PI * 2) / 12;
    const aPrev = aTip - Math.PI / 12;
    const aNext = aTip + Math.PI / 12;
    if (i === 0) segs.push(`M ${pt(aPrev, rVal)}`);
    segs.push(`Q ${pt(aTip - 0.14, rVal)} ${pt(aTip, rTip)} Q ${pt(aTip + 0.14, rVal)} ${pt(aNext, rVal)}`);
  }
  segs.push("Z");
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [{ d: segs.join(" "), kind: "fill", behind: true }]
  };
}

/** 6. Tapered Ray Sun — 12 rounded teardrop spear rays */
export function buildTaperedRaySunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.52;
  const pt = (ang: number, rad: number) => `${(Math.cos(ang) * rad).toFixed(2)} ${(Math.sin(ang) * rad).toFixed(2)}`;
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 12;
    rays.push(
      `M ${pt(a - 0.13, outerR * 0.65)} Q ${pt(a, outerR * 0.59)} ${pt(a + 0.13, outerR * 0.65)} L ${pt(a + 0.032, outerR * 0.96)} Q ${pt(a, outerR)} ${pt(a - 0.032, outerR * 0.96)} Z`
    );
  }
  return {
    bodyPath: circleD(0, 0, discR),
    accentPaths: [{ d: rays.join(" "), kind: "fill" }]
  };
}

/** 7. Star Medallion — bold disc with crisp 5-point star cutout */
export function buildStarMedallionSpec(outerR: number): ShapeRenderSpec {
  return {
    bodyPath: circleD(0, 0, outerR * 0.96),
    noBodyStroke: true,
    accentPaths: [
      { d: circleD(0, 0, outerR * 0.96), kind: "fill", behind: true },
      { d: miniStarD(0, outerR * 0.03, outerR * 0.78), kind: "cutout" }
    ]
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// SPACE FAMILY (11)
// ═══════════════════════════════════════════════════════════════════════════

/** Moon & Clouds — crescent behind two fluffy outlined clouds + stars + label below */
export function buildMoonCloudsSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const s = m.s;
  const u = m.u;
  const moonD = `M ${u(134, 16)} A ${(46 * s).toFixed(2)} ${(46 * s).toFixed(2)} 0 1 0 ${u(146, 92)} A ${(37 * s).toFixed(2)} ${(37 * s).toFixed(2)} 0 0 1 ${u(134, 16)} Z`;
  const cloudR = `M ${u(116, 96)} C ${u(106, 96)} ${u(104, 86)} ${u(108, 78)} C ${u(111, 70)} ${u(120, 68)} ${u(126, 70)} C ${u(130, 58)} ${u(144, 56)} ${u(150, 64)} C ${u(160, 56)} ${u(174, 64)} ${u(172, 76)} C ${u(182, 80)} ${u(180, 96)} ${u(166, 96)} Q ${u(154, 100)} ${u(142, 95)} Q ${u(130, 100)} ${u(116, 96)} Z`;
  const cloudL = `M ${u(54, 104)} C ${u(42, 104)} ${u(38, 94)} ${u(42, 84)} C ${u(45, 76)} ${u(54, 74)} ${u(60, 76)} C ${u(63, 64)} ${u(78, 60)} ${u(86, 70)} C ${u(96, 62)} ${u(110, 70)} ${u(108, 82)} C ${u(118, 86)} ${u(116, 104)} ${u(102, 104)} Q ${u(90, 108)} ${u(78, 103)} Q ${u(66, 108)} ${u(54, 104)} Z`;
  const solidStars = `${miniStarD(m.ux(72), m.uy(42), 6.5 * s)} ${miniStarD(m.ux(68), m.uy(58), 4.5 * s)}`;
  const outlineStars = `${miniStarD(m.ux(124), m.uy(42), 6.5 * s)} ${miniStarD(m.ux(148), m.uy(40), 9.5 * s)} ${miniStarD(m.ux(116), m.uy(58), 4.5 * s)}`;
  return {
    bodyPath: roundedRectD(-w / 2, -h / 2, w, h, 10),
    noBodyStroke: true,
    accentPaths: [
      { d: `${moonD} ${solidStars}`, kind: "fill" },
      { d: `${cloudR} ${cloudL}`, kind: "body-fill", strokeWidthScale: 1.15 },
      { d: outlineStars, kind: "body-fill", strokeWidthScale: 0.8 }
    ]
  };
}

/** Saturn + Moons — calligraphic tapered ring + fine outer ring + 2 moons */
export function buildSaturnMoonsSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const s = m.s;
  const p = m.p;
  const planetR = Math.min(w * 0.25, h * 0.38);
  const mainRing = `M ${p(30, 90)} C ${p(66, 108)} ${p(152, 92)} ${p(194, 54)} C ${p(198, 50)} ${p(198, 44)} ${p(190, 46)} C ${p(154, 78)} ${p(68, 94)} ${p(34, 84)} C ${p(26, 82)} ${p(26, 88)} ${p(30, 90)} Z`;
  const fineRing = `M ${p(24, 96)} C ${p(68, 118)} ${p(158, 100)} ${p(202, 56)}`;
  const moons = `${circleD(m.x(52), m.y(30), 6 * s)} ${circleD(m.x(170), m.y(106), 4.5 * s)}`;
  return {
    bodyPath: circleD(0, 0, planetR),
    accentPaths: [
      { d: `${mainRing} ${moons}`, kind: "fill" },
      { d: fineRing, kind: "stroke", strokeWidthScale: 0.65, opacity: 0.72 }
    ]
  };
}

/** Planetary System (Solar) — broken orbit + Nova Sun top + Saturn + Jupiter & moons + Mars + Satellite bottom */
export function buildPlanetarySystemSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 144);
  const s = m.s;
  const p = m.p;

  const swoosh1 = `M ${p(64, 44)} C ${p(102, 32)} ${p(190, 38)} ${p(194, 72)} C ${p(196, 90)} ${p(174, 104)} ${p(146, 108)} C ${p(170, 100)} ${p(186, 86)} ${p(184, 72)} C ${p(182, 44)} ${p(104, 38)} ${p(64, 44)} Z`;
  const swoosh2 = `M ${p(156, 100)} C ${p(118, 112)} ${p(30, 106)} ${p(26, 72)} C ${p(24, 54)} ${p(46, 40)} ${p(74, 36)} C ${p(50, 44)} ${p(34, 58)} ${p(36, 72)} C ${p(38, 100)} ${p(116, 106)} ${p(156, 100)} Z`;

  // Top mini Nova Sun
  const sunCx = m.x(110);
  const sunCy = m.y(17);
  const sunCorona = novaCoronaD(sunCx, sunCy, 6.2 * s, 9.2 * s, 13 * s);
  const sunCore = circleD(sunCx, sunCy, 4.4 * s);

  // Single Ringed Saturn (upper-right)
  const satX = m.x(176);
  const satY = m.y(48);
  const satBody = circleD(satX, satY, 9.5 * s);
  const satRing = ellipseD(satX, satY, 18 * s, 4.6 * s, -22);
  const satCut = `M ${p(161, 53)} Q ${p(176, 57)} ${p(191, 43)}`;

  // Banded Jupiter (lower-left) + 3 tiny Galilean moons
  const jupX = m.x(42);
  const jupY = m.y(94);
  const jupBody = circleD(jupX, jupY, 11.5 * s);
  const jupStripes = `M ${p(32, 90)} Q ${p(42, 93)} ${p(52, 90)} M ${p(31, 96)} Q ${p(42, 99)} ${p(53, 96)}`;
  const jupSpot = circleD(m.x(47), m.y(100), 1.9 * s);
  const jupMoons = `${circleD(m.x(24), m.y(106), 2.1 * s)} ${circleD(m.x(58), m.y(112), 1.8 * s)} ${circleD(m.x(22), m.y(86), 1.5 * s)}`;

  // Cratered Mars (upper-left)
  const marsBody = circleD(m.x(48), m.y(44), 7.5 * s);
  const marsCraters = `${circleD(m.x(45), m.y(42), 1.6 * s)} ${circleD(m.x(51), m.y(46), 1.2 * s)}`;

  // Bottom mini Satellite (rotated -38° around (112, 126))
  const satlCx = m.x(112);
  const satlCy = m.y(126);
  const satlS = 0.66 * s;
  const rad = (-38 * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sp = (lx: number, ly: number) => {
    const x = satlCx + (lx * cos - ly * sin) * satlS;
    const y = satlCy + (lx * sin + ly * cos) * satlS;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };
  const rectPoly = (rx: number, ry: number, rw: number, rh: number) =>
    `M ${sp(rx, ry)} L ${sp(rx + rw, ry)} L ${sp(rx + rw, ry + rh)} L ${sp(rx, ry + rh)} Z`;
  const satlFill = [
    `M ${sp(-9, -11)} L ${sp(9, -11)} L ${sp(6, -4)} L ${sp(-6, -4)} Z`,
    rectPoly(-6.5, -2.5, 13, 13),
    rectPoly(-4, 11.5, 8, 2.4),
    rectPoly(-24, -3, 14, 14),
    rectPoly(10, -3, 14, 14)
  ].join(" ");
  const satlStroke = `M ${sp(0, -18)} L ${sp(0, -11)} M ${sp(-10, 4)} L ${sp(-6.5, 4)} M ${sp(6.5, 4)} L ${sp(10, 4)}`;
  const satlGrid = [
    `M ${sp(-19.3, -3)} L ${sp(-19.3, 11)}`,
    `M ${sp(-14.7, -3)} L ${sp(-14.7, 11)}`,
    `M ${sp(-24, 1.7)} L ${sp(-10, 1.7)}`,
    `M ${sp(-24, 6.3)} L ${sp(-10, 6.3)}`,
    `M ${sp(14.7, -3)} L ${sp(14.7, 11)}`,
    `M ${sp(19.3, -3)} L ${sp(19.3, 11)}`,
    `M ${sp(10, 1.7)} L ${sp(24, 1.7)}`,
    `M ${sp(10, 6.3)} L ${sp(24, 6.3)}`
  ].join(" ");

  return {
    bodyPath: ellipseD(0, 0, w * 0.28, h * 0.21),
    noBodyStroke: true,
    accentPaths: [
      { d: `${swoosh1} ${swoosh2} ${sunCore} ${satBody} ${jupBody} ${jupMoons} ${marsBody} ${satlFill}`, kind: "fill" },
      { d: `${sunCorona} ${satRing} ${satlStroke}`, kind: "stroke", strokeWidthScale: 0.72 },
      { d: `${satCut} ${jupStripes} ${satlGrid}`, kind: "cutout-stroke", strokeWidthScale: 0.52 },
      { d: `${jupSpot} ${marsCraters}`, kind: "cutout" }
    ]
  };
}

/** Blastoff Rocket (Evolved) — sleek elongated hull + nose stripe + flush fins + layered flame plume */
export function buildBlastoffRocketSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 136, 144);
  const p = m.p;
  const body = `M ${p(68, 6)} C ${p(94, 24)} ${p(104, 58)} ${p(98, 92)} C ${p(96, 98)} ${p(90, 102)} ${p(82, 102)} L ${p(54, 102)} C ${p(46, 102)} ${p(40, 98)} ${p(38, 92)} C ${p(32, 58)} ${p(42, 24)} ${p(68, 6)} Z`;
  // Inner fin edges tucked behind the fuselage (x=48 / x=88) so there is zero gap
  const fins = `M ${p(48, 68)} C ${p(24, 74)} ${p(10, 90)} ${p(14, 114)} Q ${p(28, 102)} ${p(48, 98)} Z M ${p(88, 68)} C ${p(112, 74)} ${p(126, 90)} ${p(122, 114)} Q ${p(108, 102)} ${p(88, 98)} Z`;
  const innerFlame = `M ${p(59, 102)} Q ${p(58, 118)} ${p(68, 128)} Q ${p(78, 118)} ${p(77, 102)} Z`;
  const outerFlame = `M ${p(52, 102)} Q ${p(48, 124)} ${p(58, 124)} Q ${p(68, 140)} ${p(78, 124)} Q ${p(88, 124)} ${p(84, 102)} Z`;
  const noseStripe = `M ${p(48, 30)} Q ${p(68, 34)} ${p(88, 30)}`;
  return {
    bodyPath: body,
    accentPaths: [
      { d: `${fins} ${innerFlame}`, kind: "fill", behind: true },
      { d: outerFlame, kind: "stroke", strokeWidthScale: 0.9, behind: true },
      { d: noseStripe, kind: "inner-frame", strokeWidthScale: 0.85 }
    ]
  };
}

/** Glass-Dome Saucer — clean open glass dome for text + solid saucer rim + 3 oval portholes + 3 pods */
export function buildGlassDomeSaucerSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const dome = `M ${p(56, 78)} A ${(54 * m.sx).toFixed(2)} ${(54 * m.sy).toFixed(2)} 0 0 1 ${p(164, 78)} Z`;
  const rim = ellipseD(m.x(110), m.y(90), 82 * m.sx, 24 * m.sy);
  const pods = `${ellipseD(m.x(66), m.y(112), 8 * m.sx, 6 * m.sy)} ${ellipseD(m.x(110), m.y(118), 9 * m.sx, 7 * m.sy)} ${ellipseD(m.x(154), m.y(112), 8 * m.sx, 6 * m.sy)}`;
  const portholes = `${ellipseD(m.x(60), m.y(90), 11 * m.sx, 5.5 * m.sy)} ${ellipseD(m.x(110), m.y(96), 13 * m.sx, 6 * m.sy)} ${ellipseD(m.x(160), m.y(90), 11 * m.sx, 5.5 * m.sy)}`;
  return {
    bodyPath: dome,
    accentPaths: [
      { d: pods, kind: "fill", behind: true },
      { d: rim, kind: "fill" },
      { d: portholes, kind: "cutout-stroke", strokeWidthScale: 1.0 }
    ]
  };
}

/** Retro Antenna UFO — open glass bubble for text + tapered antenna + solid saucer hull + 5 horizontal portholes */
export function buildRetroAntennaUfoSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const s = m.s;
  const dome = `M ${p(60, 82)} A ${(50 * m.sx).toFixed(2)} ${(48 * m.sy).toFixed(2)} 0 0 1 ${p(160, 82)} Z`;
  const antenna = `M ${p(107, 32)} L ${p(113, 32)} L ${p(111.5, 16)} L ${p(108.5, 16)} Z ${circleD(m.x(110), m.y(14), 4 * s)}`;
  const hull = `M ${p(22, 94)} C ${p(22, 82)} ${p(60, 78)} ${p(110, 78)} C ${p(160, 78)} ${p(198, 82)} ${p(198, 94)} C ${p(198, 103)} ${p(176, 107)} ${p(162, 108)} L ${p(148, 126)} L ${p(72, 126)} L ${p(58, 108)} C ${p(44, 107)} ${p(22, 103)} ${p(22, 94)} Z`;
  const dots = [54, 82, 110, 138, 166].map((vx) => circleD(m.x(vx), m.y(95), 4.2 * s)).join(" ");
  return {
    bodyPath: dome,
    accentPaths: [
      { d: `${antenna} ${hull}`, kind: "fill" },
      { d: dots, kind: "cutout" }
    ]
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ROAD SIGNS FAMILY (8)
// ═══════════════════════════════════════════════════════════════════════════

/** 1. Stop Sign (Evolved) — bold octagonal rim + inner frame + top/bottom bolts (no post) */
export function buildEvolvedStopSignSpec(outerR: number): ShapeRenderSpec {
  const oct = (r: number) => {
    const pts: string[] = [];
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + Math.PI / 8 + (i * Math.PI) / 4;
      pts.push(`${i === 0 ? "M" : "L"} ${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`);
    }
    pts.push("Z");
    return pts.join(" ");
  };
  const boltR = Math.max(1.2, outerR * 0.042);
  const bolts = `${circleD(0, -outerR * 0.68, boltR)} ${circleD(0, outerR * 0.68, boltR)}`;
  return {
    bodyPath: oct(outerR),
    accentPaths: [
      { d: oct(outerR * 0.84), kind: "inner-frame", strokeWidthScale: 0.85 },
      { d: bolts, kind: "inner-fill", opacity: 0.75 }
    ]
  };
}

/** 2. Yield Sign (Evolved) — bold thick safety rim + inner triangle clearing */
export function buildEvolvedYieldSignSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const outer = `M ${p(48, 18)} L ${p(172, 18)} Q ${p(182, 18)} ${p(177, 28)} L ${p(116, 124)} Q ${p(110, 133)} ${p(104, 124)} L ${p(43, 28)} Q ${p(38, 18)} ${p(48, 18)} Z`;
  const inner = `M ${p(62, 28)} L ${p(158, 28)} Q ${p(163, 28)} ${p(160, 33)} L ${p(113, 108)} Q ${p(110, 113)} ${p(107, 108)} L ${p(60, 33)} Q ${p(57, 28)} ${p(62, 28)} Z`;
  const bolt = circleD(m.x(110), m.y(36), 2.1 * m.s);
  return {
    bodyPath: inner,
    accentPaths: [
      { d: outer, kind: "fill", behind: true },
      { d: inner, kind: "inner-frame", strokeWidthScale: 0.75 },
      { d: bolt, kind: "inner-fill", opacity: 0.65 }
    ]
  };
}

/** 3. Caution Diamond (Evolved) — rounded diamond + inner frame + hazard corner triangles */
export function buildEvolvedWarningSignSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const outer = `M ${p(110, 10)} Q ${p(114, 10)} ${p(117, 13)} L ${p(178, 66)} Q ${p(182, 70)} ${p(178, 74)} L ${p(117, 127)} Q ${p(114, 130)} ${p(110, 130)} Q ${p(106, 130)} ${p(103, 127)} L ${p(42, 74)} Q ${p(38, 70)} ${p(42, 66)} L ${p(103, 13)} Q ${p(106, 10)} ${p(110, 10)} Z`;
  const inner = `M ${p(110, 19)} L ${p(169, 70)} L ${p(110, 121)} L ${p(51, 70)} Z`;
  const caps = `M ${p(110, 24)} L ${p(121, 34)} L ${p(99, 34)} Z M ${p(110, 116)} L ${p(121, 106)} L ${p(99, 106)} Z`;
  return {
    bodyPath: outer,
    accentPaths: [
      { d: inner, kind: "inner-frame", strokeWidthScale: 0.78 },
      { d: caps, kind: "inner-fill", opacity: 0.82 }
    ]
  };
}

/** 4. Interstate Shield (Evolved) — curved crest + filled top crown band + 3 crown dots */
export function buildEvolvedInterstateSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const s = m.s;
  const shield = `M ${p(60, 24)} Q ${p(85, 32)} ${p(110, 16)} Q ${p(135, 32)} ${p(160, 24)} Q ${p(174, 56)} ${p(160, 92)} Q ${p(146, 120)} ${p(110, 130)} Q ${p(74, 120)} ${p(60, 92)} Q ${p(46, 56)} ${p(60, 24)} Z`;
  // Exact crown cap polygon hugging the top curves down to y = 48
  const crownCap = `M ${p(60, 24)} Q ${p(85, 32)} ${p(110, 16)} Q ${p(135, 32)} ${p(160, 24)} Q ${p(165, 36)} ${p(164, 48)} L ${p(56, 48)} Q ${p(55, 36)} ${p(60, 24)} Z`;
  const divider = `M ${p(56, 48)} L ${p(164, 48)}`;
  const dots = `${circleD(m.x(94), m.y(36), 2.1 * s)} ${circleD(m.x(110), m.y(33), 2.3 * s)} ${circleD(m.x(126), m.y(36), 2.1 * s)}`;
  return {
    bodyPath: shield,
    accentPaths: [
      { d: crownCap, kind: "fill" },
      { d: divider, kind: "inner-frame", strokeWidthScale: 0.9 },
      { d: dots, kind: "cutout" }
    ]
  };
}

/** 5. US Route Shield (Evolved) — sculpted shoulders + inner shield border + divider + bolt */
export function buildEvolvedRouteSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const outer = `M ${p(110, 14)} Q ${p(130, 24)} ${p(152, 20)} L ${p(166, 36)} Q ${p(154, 48)} ${p(162, 76)} Q ${p(156, 110)} ${p(110, 128)} Q ${p(64, 110)} ${p(58, 76)} Q ${p(66, 48)} ${p(54, 36)} L ${p(68, 20)} Q ${p(90, 24)} ${p(110, 14)} Z`;
  const inner = `M ${p(110, 22)} Q ${p(127, 31)} ${p(146, 27)} L ${p(156, 39)} Q ${p(146, 50)} ${p(154, 75)} Q ${p(148, 103)} ${p(110, 119)} Q ${p(72, 103)} ${p(66, 75)} Q ${p(74, 50)} ${p(64, 39)} L ${p(74, 27)} Q ${p(93, 31)} ${p(110, 22)} Z`;
  const bar = `M ${p(68, 47)} L ${p(152, 47)}`;
  const bolt = circleD(m.x(110), m.y(35), 2.2 * m.s);
  return {
    bodyPath: outer,
    accentPaths: [
      { d: `${inner} ${bar}`, kind: "inner-frame", strokeWidthScale: 0.7 },
      { d: bolt, kind: "inner-fill", opacity: 0.72 }
    ]
  };
}

/** 6. Street Signpost — vertical pole + finial ball + directional blade + inner frame + rivet */
export function buildStreetSignpostSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const s = m.s;
  const pole = `${roundedRectD(m.x(28), m.y(24), 7 * m.sx, 102 * m.sy, 3.5 * s)} ${circleD(m.x(31.5), m.y(19), 5 * s)}`;
  const base = roundedRectD(m.x(20), m.y(122), 23 * m.sx, 4 * m.sy, 2 * s);
  const blade = `M ${p(32, 42)} L ${p(166, 42)} Q ${p(170, 42)} ${p(173, 45)} L ${p(196, 68)} Q ${p(199, 71)} ${p(196, 74)} L ${p(173, 97)} Q ${p(170, 100)} ${p(166, 100)} L ${p(32, 100)} Q ${p(28, 100)} ${p(28, 96)} L ${p(28, 46)} Q ${p(28, 42)} ${p(32, 42)} Z`;
  const inner = `M ${p(38, 49)} L ${p(163, 49)} L ${p(185, 71)} L ${p(163, 93)} L ${p(38, 93)} Z`;
  const rivet = circleD(m.x(44), m.y(71), 2.3 * s);
  return {
    bodyPath: blade,
    accentPaths: [
      { d: pole, kind: "fill", behind: true },
      { d: base, kind: "fill", opacity: 0.45, behind: true },
      { d: inner, kind: "inner-frame", strokeWidthScale: 0.65 },
      { d: rivet, kind: "inner-fill", opacity: 0.8 }
    ]
  };
}

/** 7. Highway Exit Sign — twin gantry posts + upper-right EXIT rider tab + double-bordered plaque */
export function buildHighwayExitSignSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const s = m.s;
  const posts = `${roundedRectD(m.x(52), m.y(106), 6 * m.sx, 22 * m.sy, 2 * s)} ${roundedRectD(m.x(162), m.y(106), 6 * m.sx, 22 * m.sy, 2 * s)}`;
  const tab = `M ${p(134, 38)} L ${p(134, 20)} Q ${p(134, 14)} ${p(140, 14)} L ${p(184, 14)} Q ${p(190, 14)} ${p(190, 20)} L ${p(190, 38)} Z`;
  const tabDots = `${circleD(m.x(150), m.y(26), 1.8 * s)} ${circleD(m.x(162), m.y(26), 1.8 * s)} ${circleD(m.x(174), m.y(26), 1.8 * s)}`;
  const plaque = roundedRectD(m.x(24), m.y(36), 172 * m.sx, 72 * m.sy, 10 * s);
  const inner = roundedRectD(m.x(31), m.y(43), 158 * m.sx, 58 * m.sy, 6 * s);
  return {
    bodyPath: plaque,
    accentPaths: [
      { d: posts, kind: "fill", opacity: 0.8, behind: true },
      { d: tab, kind: "fill", behind: true },
      { d: tabDots, kind: "cutout" },
      { d: inner, kind: "inner-frame", strokeWidthScale: 0.72 }
    ]
  };
}

/** 8. Crossroad Post — central vertical post + angled back blade + main foreground blade */
export function buildCrossroadPostSpec(w: number, h: number): ShapeRenderSpec {
  const m = makeMapper(w, h, 220, 140);
  const p = m.p;
  const s = m.s;
  const post = roundedRectD(m.x(106), m.y(16), 8 * m.sx, 112 * m.sy, 3 * s);
  const backBlade = `M ${p(106, 30)} L ${p(44, 30)} L ${p(30, 44)} L ${p(44, 58)} L ${p(106, 58)} Z`;
  const frontBlade = `M ${p(38, 52)} L ${p(170, 52)} L ${p(192, 76)} L ${p(170, 100)} L ${p(38, 100)} Q ${p(32, 100)} ${p(32, 94)} L ${p(32, 58)} Q ${p(32, 52)} ${p(38, 52)} Z`;
  const inner = `M ${p(41, 59)} L ${p(167, 59)} L ${p(182, 76)} L ${p(167, 93)} L ${p(41, 93)} Z`;
  return {
    bodyPath: frontBlade,
    accentPaths: [
      { d: post, kind: "fill", behind: true },
      { d: backBlade, kind: "fill", opacity: 0.22, behind: true },
      { d: backBlade, kind: "stroke", strokeWidthScale: 0.72, behind: true },
      { d: inner, kind: "inner-frame", strokeWidthScale: 0.65 }
    ]
  };
}

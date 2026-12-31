import { BranchLineStyle, LayoutMode, NodeShape, ShapeFamilyId } from "./types";
import {
  buildBlastoffRocketSpec,
  buildBoldRaySunSpec,
  buildCrossroadPostSpec,
  buildEvolvedInterstateSpec,
  buildEvolvedRouteSpec,
  buildEvolvedStopSignSpec,
  buildEvolvedWarningSignSpec,
  buildEvolvedYieldSignSpec,
  buildFlameCrownSunSpec,
  buildGlassDomeSaucerSpec,
  buildHighwayExitSignSpec,
  buildMoonCloudsSpec,
  buildNovaSunSpec,
  buildPlanetarySystemSpec,
  buildRetroAntennaUfoSpec,
  buildSaturnMoonsSpec,
  buildSharpCoronaSunSpec,
  buildSolarFlareSunSpec,
  buildStarMedallionSpec,
  buildStreetSignpostSpec,
  buildTaperedRaySunSpec
} from "./compShapes";

export interface ShapeFamilyDefinition {
  id: ShapeFamilyId;
  label: string;
}

export const SHAPE_FAMILIES: ShapeFamilyDefinition[] = [
  { id: "basic", label: "Basic" },
  { id: "geometric", label: "Geometric" },
  { id: "sun", label: "Sun" },
  { id: "space", label: "Space" },
  { id: "signs", label: "Signs" }
];

export interface ShapeDefinition {
  id: NodeShape;
  label: string;
  family: ShapeFamilyId;
}

export interface ShapeAccentPath {
  d: string;
  /**
   * "fill"          = filled decorative elements (sun rays, domes, fins, moons, posts)
   * "stroke"        = stroked decorative lines (pill rays, corona, rings, dashed constellation)
   * "inner-frame"   = inset road-sign double border / divider (stroked, inverts on solid fills)
   * "inner-fill"    = interior filled details (alien eyes, bolts) that invert on solid fills
   * "cutout"        = filled with node background (star medallion cutout, UFO portholes, craters)
   * "cutout-stroke" = stroked with node background (planet stripes, satellite solar grid, saucer ovals)
   * "body-fill"     = filled with node body fill & stroked with node stroke (foreground clouds/stars)
   */
  kind: "fill" | "stroke" | "inner-frame" | "inner-fill" | "cutout" | "cutout-stroke" | "body-fill";
  strokeWidthScale?: number;
  opacity?: number;
  dashArray?: string;
  /** When true, renders behind the primary bodyPath */
  behind?: boolean;
}

export interface ShapeRenderSpec {
  bodyPath: string;
  /** When true, the body path provides fill/hit-area only while accentPaths draw the visible outline */
  noBodyStroke?: boolean;
  accentPaths?: ShapeAccentPath[];
}

export const NODE_SHAPES: ShapeDefinition[] = [
  // Basic — Row 1: Smooth & Rectangular
  { id: "rounded", label: "Rounded", family: "basic" },
  { id: "pill", label: "Pill", family: "basic" },
  { id: "rectangle", label: "Rectangle", family: "basic" },
  { id: "oval", label: "Oval", family: "basic" },
  // Basic — Row 2: Special & Organic
  { id: "circle", label: "Circle", family: "basic" },
  { id: "line", label: "Line", family: "basic" },
  { id: "line-dashed", label: "Dashed Line", family: "basic" },
  { id: "cloud", label: "Cloud", family: "basic" },
  // Basic — Row 3: Geometric Polygons
  { id: "diamond", label: "Diamond", family: "basic" },
  { id: "hexagon", label: "Hexagon", family: "basic" },
  { id: "honeycomb", label: "Honeycomb", family: "basic" },
  { id: "octagon", label: "Octagon", family: "basic" },

  // Geometric Family (8)
  { id: "triangle", label: "Triangle", family: "geometric" },
  { id: "right-triangle", label: "Right Triangle", family: "geometric" },
  { id: "pentagon", label: "Pentagon", family: "geometric" },
  { id: "parallelogram", label: "Parallelogram", family: "geometric" },
  { id: "arrow-right", label: "Right Arrow", family: "geometric" },
  { id: "arrow-double", label: "Double Arrow", family: "geometric" },
  { id: "callout-oval", label: "Speech Bubble", family: "geometric" },
  { id: "callout-rect", label: "Square Callout", family: "geometric" },

  // Sun & Stars Family (8)
  { id: "sun-classic", label: "Bold Ray Sun", family: "sun" },
  { id: "sun-wavy", label: "Flame Crown Sun", family: "sun" },
  { id: "sun-burst", label: "Solar Flare", family: "sun" },
  { id: "sun-eclipse", label: "Nova Starburst", family: "sun" },
  { id: "sun-scallop", label: "Sharp Corona", family: "sun" },
  { id: "sun-ticks", label: "Tapered Ray Sun", family: "sun" },
  { id: "star", label: "Classic Star", family: "sun" },
  { id: "star-badge", label: "Star Medallion", family: "sun" },

  // Space Family (8)
  { id: "moon-clouds", label: "Moon & Clouds", family: "space" },
  { id: "space-orbit", label: "Star Orbit", family: "space" },
  { id: "space-alien", label: "Cosmic Alien", family: "space" },
  { id: "space-planet", label: "Saturn + Moons", family: "space" },
  { id: "space-solar", label: "Planetary System", family: "space" },
  { id: "space-rocket", label: "Blastoff Rocket", family: "space" },
  { id: "space-saucer", label: "Glass-Dome Saucer", family: "space" },
  { id: "space-ufo", label: "Retro Antenna UFO", family: "space" },

  // Signs Family (8)
  { id: "sign-stop", label: "Stop Sign", family: "signs" },
  { id: "sign-yield", label: "Yield Sign", family: "signs" },
  { id: "sign-warning", label: "Caution Diamond", family: "signs" },
  { id: "sign-interstate", label: "Interstate Shield", family: "signs" },
  { id: "sign-route", label: "US Route Shield", family: "signs" },
  { id: "sign-post-right", label: "Street Signpost", family: "signs" },
  { id: "sign-banner", label: "Highway Exit Sign", family: "signs" },
  { id: "sign-crossroad", label: "Crossroad Post", family: "signs" }
];

export function isLineShape(shape: NodeShape): boolean {
  return shape === "line" || shape === "line-dashed";
}

export function getShapeFamily(shape: NodeShape): ShapeFamilyId {
  return NODE_SHAPES.find((s) => s.id === shape)?.family ?? "basic";
}

export function isFullSunShape(shape: NodeShape): boolean {
  return shape.startsWith("sun-") && shape !== "sun-sunrise";
}

export function isSquareRadialShape(shape: NodeShape): boolean {
  return (
    shape === "circle" ||
    shape === "pentagon" ||
    shape === "star" ||
    shape === "star-badge" ||
    shape === "space-star-rounded" ||
    shape === "space-star-6" ||
    shape === "space-sparkle" ||
    shape === "space-starburst" ||
    shape === "honeycomb" ||
    shape === "sign-stop" ||
    isFullSunShape(shape)
  );
}

/**
 * Generates the structured SVG render spec (primary body + optional multi-part rays/frames)
 * for a node shape centered at (0, 0) with width w and height h.
 */
export function buildNodeShapeSpec(shape: NodeShape, w: number, h: number): ShapeRenderSpec {
  const hw = w / 2;
  const hh = h / 2;
  const minHalf = Math.min(hw, hh);

  switch (shape) {
    // Sun & Stars (10)
    case "sun-classic":
      return buildBoldRaySunSpec(minHalf);
    case "sun-wavy":
      return buildFlameCrownSunSpec(minHalf);
    case "sun-burst":
      return buildSolarFlareSunSpec(minHalf);
    case "sun-eclipse":
      return buildNovaSunSpec(minHalf);
    case "sun-scallop":
      return buildSharpCoronaSunSpec(minHalf);
    case "sun-ticks":
      return buildTaperedRaySunSpec(minHalf);
    case "star-badge":
      return buildStarMedallionSpec(minHalf);
    // Space (8)
    case "moon-clouds":
      return buildMoonCloudsSpec(w, h);
    case "space-orbit":
      return buildStarOrbitSpec(w, h);
    case "space-alien":
      return buildAlienSpec(w, h);
    case "space-planet":
      return buildSaturnMoonsSpec(w, h);
    case "space-solar":
      return buildPlanetarySystemSpec(w, h);
    case "space-rocket":
      return buildBlastoffRocketSpec(w, h);
    case "space-saucer":
      return buildGlassDomeSaucerSpec(w, h);
    case "space-ufo":
      return buildRetroAntennaUfoSpec(w, h);
    // Signs (8)
    case "sign-stop":
      return buildEvolvedStopSignSpec(minHalf);
    case "sign-yield":
      return buildEvolvedYieldSignSpec(w, h);
    case "sign-warning":
      return buildEvolvedWarningSignSpec(w, h);
    case "sign-interstate":
      return buildEvolvedInterstateSpec(w, h);
    case "sign-route":
      return buildEvolvedRouteSpec(w, h);
    case "sign-post-right":
      return buildStreetSignpostSpec(w, h);
    case "sign-banner":
      return buildHighwayExitSignSpec(w, h);
    case "sign-crossroad":
      return buildCrossroadPostSpec(w, h);
    // Legacy compatibility fallbacks
    case "space-constellation":
    case "space-comet":
    case "space-quantum":
    case "star-needle":
    case "star-trio":
    case "moon-triple":
    case "moon-phases":
    case "space-moon":
      return { bodyPath: buildNodeShapePath("rounded", w, h) };
    case "sun-sunrise":
      return buildSunriseSpec(w, h);
    case "sun-dotted":
      return buildDottedSunSpec(minHalf);
    case "space-star-rounded":
      return { bodyPath: buildRoundedStarPath(minHalf, 5, 0.48, 0.24) };
    case "space-star-6":
      return { bodyPath: buildNPointStarPath(minHalf, 6, 0.56) };
    case "space-sparkle":
      return { bodyPath: buildSparklePath(minHalf) };
    case "space-starburst":
      return { bodyPath: buildNPointStarPath(minHalf, 8, 0.54) };
    case "sign-post-left":
      return buildSignpostSpec(w, h, "left");
    default:
      return { bodyPath: buildNodeShapePath(shape, w, h) };
  }
}

/**
 * Generates an SVG path string for a node shape centered at (0, 0) with width w and height h.
 */
export function buildNodeShapePath(shape: NodeShape, w: number, h: number): string {
  const hw = w / 2;
  const hh = h / 2;

  switch (shape) {
    case "rectangle": {
      const r = 3;
      return roundedRectPath(-hw, -hh, w, h, r);
    }
    case "rounded": {
      const r = Math.min(12, hh, hw);
      return roundedRectPath(-hw, -hh, w, h, r);
    }
    case "pill": {
      const r = hh;
      return roundedRectPath(-hw, -hh, w, h, r);
    }
    case "oval": {
      // Smooth ellipse enclosing text cleanly
      const rx = hw + 6;
      const ry = hh + 5;
      return `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0 Z`;
    }
    case "circle": {
      // True 1:1 round circle
      const r = Math.min(hw, hh);
      return circlePath(0, 0, r);
    }
    case "diamond": {
      return `M 0 ${-hh} L ${hw} 0 L 0 ${hh} L ${-hw} 0 Z`;
    }
    case "triangle": {
      return `M 0 ${(-hh).toFixed(2)} L ${hw.toFixed(2)} ${hh.toFixed(2)} L ${(-hw).toFixed(2)} ${hh.toFixed(2)} Z`;
    }
    case "right-triangle": {
      return `M ${(-hw).toFixed(2)} ${(-hh).toFixed(2)} L ${hw.toFixed(2)} ${hh.toFixed(2)} L ${(-hw).toFixed(2)} ${hh.toFixed(2)} Z`;
    }
    case "pentagon": {
      const r = Math.min(hw, hh);
      const pts: string[] = [];
      for (let i = 0; i < 5; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        const x = (Math.cos(angle) * r).toFixed(2);
        const y = (Math.sin(angle) * r).toFixed(2);
        pts.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
      }
      pts.push("Z");
      return pts.join(" ");
    }
    case "parallelogram": {
      const skew = Math.min(22, w * 0.18, h * 0.45);
      return [
        `M ${(-hw + skew).toFixed(2)} ${(-hh).toFixed(2)}`,
        `L ${hw.toFixed(2)} ${(-hh).toFixed(2)}`,
        `L ${(hw - skew).toFixed(2)} ${hh.toFixed(2)}`,
        `L ${(-hw).toFixed(2)} ${hh.toFixed(2)}`,
        "Z"
      ].join(" ");
    }
    case "arrow-right": {
      const shaftHalfH = hh * 0.52;
      const headW = Math.min(w * 0.36, hh * 1.15);
      const neckX = hw - headW;
      return [
        `M ${(-hw).toFixed(2)} ${(-shaftHalfH).toFixed(2)}`,
        `L ${neckX.toFixed(2)} ${(-shaftHalfH).toFixed(2)}`,
        `L ${neckX.toFixed(2)} ${(-hh).toFixed(2)}`,
        `L ${hw.toFixed(2)} 0`,
        `L ${neckX.toFixed(2)} ${hh.toFixed(2)}`,
        `L ${neckX.toFixed(2)} ${shaftHalfH.toFixed(2)}`,
        `L ${(-hw).toFixed(2)} ${shaftHalfH.toFixed(2)}`,
        "Z"
      ].join(" ");
    }
    case "arrow-double": {
      const shaftHalfH = hh * 0.52;
      const headW = Math.min(w * 0.28, hh * 0.98);
      const leftNeck = -hw + headW;
      const rightNeck = hw - headW;
      return [
        `M ${(-hw).toFixed(2)} 0`,
        `L ${leftNeck.toFixed(2)} ${(-hh).toFixed(2)}`,
        `L ${leftNeck.toFixed(2)} ${(-shaftHalfH).toFixed(2)}`,
        `L ${rightNeck.toFixed(2)} ${(-shaftHalfH).toFixed(2)}`,
        `L ${rightNeck.toFixed(2)} ${(-hh).toFixed(2)}`,
        `L ${hw.toFixed(2)} 0`,
        `L ${rightNeck.toFixed(2)} ${hh.toFixed(2)}`,
        `L ${rightNeck.toFixed(2)} ${shaftHalfH.toFixed(2)}`,
        `L ${leftNeck.toFixed(2)} ${shaftHalfH.toFixed(2)}`,
        `L ${leftNeck.toFixed(2)} ${hh.toFixed(2)}`,
        "Z"
      ].join(" ");
    }
    case "callout-oval": {
      const tailH = Math.min(14, h * 0.24);
      const cy = -tailH * 0.45;
      const rx = hw;
      const ry = Math.max(4, hh - tailH * 0.55);
      // Ellipse junction angles for bottom-left speech tail
      const a1 = (122 * Math.PI) / 180;
      const a2 = (146 * Math.PI) / 180;
      const x1 = Math.cos(a1) * rx;
      const y1 = cy + Math.sin(a1) * ry;
      const x2 = Math.cos(a2) * rx;
      const y2 = cy + Math.sin(a2) * ry;
      const tipX = -hw * 0.78;
      const tipY = hh;
      return [
        `M ${x2.toFixed(2)} ${y2.toFixed(2)}`,
        `A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`,
        `Q ${(x1 - rx * 0.14).toFixed(2)} ${(hh * 0.92).toFixed(2)} ${tipX.toFixed(2)} ${tipY.toFixed(2)}`,
        `Q ${(x2 - rx * 0.02).toFixed(2)} ${(y2 + tailH * 0.65).toFixed(2)} ${x2.toFixed(2)} ${y2.toFixed(2)}`,
        "Z"
      ].join(" ");
    }
    case "callout-rect": {
      const tailW = Math.min(14, w * 0.16, h * 0.32);
      const tailHalfH = Math.min(10, h * 0.22);
      const xL = -hw + tailW;
      const xR = hw;
      const yT = -hh;
      const yB = hh;
      const r = Math.min(8, (xR - xL) * 0.2, h * 0.24);
      return [
        `M ${(xL + r).toFixed(2)} ${yT.toFixed(2)}`,
        `L ${(xR - r).toFixed(2)} ${yT.toFixed(2)}`,
        `Q ${xR.toFixed(2)} ${yT.toFixed(2)} ${xR.toFixed(2)} ${(yT + r).toFixed(2)}`,
        `L ${xR.toFixed(2)} ${(yB - r).toFixed(2)}`,
        `Q ${xR.toFixed(2)} ${yB.toFixed(2)} ${(xR - r).toFixed(2)} ${yB.toFixed(2)}`,
        `L ${(xL + r).toFixed(2)} ${yB.toFixed(2)}`,
        `Q ${xL.toFixed(2)} ${yB.toFixed(2)} ${xL.toFixed(2)} ${(yB - r).toFixed(2)}`,
        `L ${xL.toFixed(2)} ${tailHalfH.toFixed(2)}`,
        `L ${(-hw).toFixed(2)} 0`,
        `L ${xL.toFixed(2)} ${(-tailHalfH).toFixed(2)}`,
        `L ${xL.toFixed(2)} ${(yT + r).toFixed(2)}`,
        `Q ${xL.toFixed(2)} ${yT.toFixed(2)} ${(xL + r).toFixed(2)} ${yT.toFixed(2)}`,
        "Z"
      ].join(" ");
    }
    case "star": {
      return buildStarPath(Math.min(hw, hh));
    }
    case "hexagon": {
      const inset = Math.min(18, hw * 0.35);
      const x0 = -hw - inset * 0.4;
      const x1 = -hw + inset * 0.6;
      const x2 = hw - inset * 0.6;
      const x3 = hw + inset * 0.4;
      return `M ${x1} ${-hh} L ${x2} ${-hh} L ${x3} 0 L ${x2} ${hh} L ${x1} ${hh} L ${x0} 0 Z`;
    }
    case "honeycomb": {
      // Pointy-top regular hexagon
      const r = Math.min(hw, hh);
      const pts: string[] = [];
      for (let i = 0; i < 6; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 3;
        const x = (Math.cos(angle) * r).toFixed(2);
        const y = (Math.sin(angle) * r).toFixed(2);
        pts.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
      }
      pts.push("Z");
      return pts.join(" ");
    }
    case "octagon": {
      const cut = Math.min(12, hh * 0.55, hw * 0.25);
      return [
        `M ${-hw + cut} ${-hh}`,
        `L ${hw - cut} ${-hh}`,
        `L ${hw} ${-hh + cut}`,
        `L ${hw} ${hh - cut}`,
        `L ${hw - cut} ${hh}`,
        `L ${-hw + cut} ${hh}`,
        `L ${-hw} ${hh - cut}`,
        `L ${-hw} ${-hh + cut}`,
        "Z"
      ].join(" ");
    }
    case "cloud": {
      return buildCloudPath(w, h);
    }
    case "line":
    case "line-dashed": {
      // MindNode-style clean underline under the node text
      return `M ${-hw} ${hh - 1} L ${hw} ${hh - 1}`;
    }
    default:
      return buildNodeShapeSpec(shape, w, h).bodyPath;
  }
}

function circlePath(cx: number, cy: number, r: number): string {
  const rr = r.toFixed(2);
  const x0 = (cx - r).toFixed(2);
  const x1 = (cx + r).toFixed(2);
  const y = cy.toFixed(2);
  return `M ${x0} ${y} A ${rr} ${rr} 0 1 0 ${x1} ${y} A ${rr} ${rr} 0 1 0 ${x0} ${y} Z`;
}

function buildSunriseSpec(w: number, h: number): ShapeRenderSpec {
  const hw = w / 2;
  const hh = h / 2;
  const baseY = hh * 0.68;
  const domeR = Math.min(hw * 0.64, hh * 1.12);
  const bodyPath = [
    `M ${(-domeR).toFixed(2)} ${baseY.toFixed(2)}`,
    `A ${domeR.toFixed(2)} ${domeR.toFixed(2)} 0 0 1 ${domeR.toFixed(2)} ${baseY.toFixed(2)}`,
    "Z"
  ].join(" ");

  const horizonPath = `M ${(-hw * 0.96).toFixed(2)} ${baseY.toFixed(2)} L ${(hw * 0.96).toFixed(2)} ${baseY.toFixed(2)}`;
  const rayStartR = domeR + Math.max(1.5, domeR * 0.12);
  const rayEndR = Math.min(hw * 0.94, baseY + hh * 0.92);
  const count = 9;
  const rays: string[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const a = Math.PI + t * Math.PI; // PI (left) -> 2*PI (right) across top arc
    const endR = i % 2 === 0 ? rayEndR : rayStartR + (rayEndR - rayStartR) * 0.65;
    const x1 = (Math.cos(a) * rayStartR).toFixed(2);
    const y1 = (baseY + Math.sin(a) * rayStartR).toFixed(2);
    const x2 = (Math.cos(a) * endR).toFixed(2);
    const y2 = (baseY + Math.sin(a) * endR).toFixed(2);
    rays.push(`M ${x1} ${y1} L ${x2} ${y2}`);
  }
  return {
    bodyPath,
    accentPaths: [
      { d: horizonPath, kind: "stroke", strokeWidthScale: 1.0 },
      { d: rays.join(" "), kind: "stroke", strokeWidthScale: 0.95 }
    ]
  };
}

function buildDottedSunSpec(outerR: number): ShapeRenderSpec {
  const discR = outerR * 0.6;
  const count = 12;
  const dots: string[] = [];
  const innerDotR = discR + (outerR - discR) * 0.36;
  const outerDotR = outerR - Math.max(1.1, outerR * 0.055);
  const rInner = Math.max(0.85, outerR * 0.058);
  const rOuter = Math.max(0.65, outerR * 0.042);

  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / count;
    dots.push(circlePath(Math.cos(a) * innerDotR, Math.sin(a) * innerDotR, rInner));
    if (i % 2 === 0 || outerR >= 16) {
      const dist = i % 2 === 0 ? outerDotR : innerDotR + (outerDotR - innerDotR) * 0.62;
      dots.push(circlePath(Math.cos(a) * dist, Math.sin(a) * dist, rOuter));
    }
  }
  return {
    bodyPath: circlePath(0, 0, discR),
    accentPaths: [{ d: dots.join(" "), kind: "fill" }]
  };
}

function roundedPolygonPath(points: Array<[number, number]>, cornerRadius: number): string {
  const n = points.length;
  const parts: string[] = [];
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const d1 = Math.hypot(v1x, v1y) || 1;
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const d2 = Math.hypot(v2x, v2y) || 1;

    const r = Math.min(cornerRadius, d1 * 0.35, d2 * 0.35);
    const p1x = curr[0] + (v1x / d1) * r;
    const p1y = curr[1] + (v1y / d1) * r;
    const p2x = curr[0] + (v2x / d2) * r;
    const p2y = curr[1] + (v2y / d2) * r;

    parts.push(`${i === 0 ? "M" : "L"} ${p1x.toFixed(2)} ${p1y.toFixed(2)}`);
    parts.push(`Q ${curr[0].toFixed(2)} ${curr[1].toFixed(2)} ${p2x.toFixed(2)} ${p2y.toFixed(2)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

function signpostPath(hw: number, hh: number, dir: "left" | "right", inset = 0): string {
  const xL = -hw + inset;
  const xR = hw - inset;
  const yT = -hh + inset;
  const yB = hh - inset;
  const tipDepth = Math.min(20, (xR - xL) * 0.24, (yB - yT) * 0.55);
  const r = Math.min(6, (yB - yT) * 0.22);

  if (dir === "right") {
    return roundedPolygonPath(
      [
        [xL, yT],
        [xR - tipDepth, yT],
        [xR, 0],
        [xR - tipDepth, yB],
        [xL, yB]
      ],
      r
    );
  }
  return roundedPolygonPath(
    [
      [xL + tipDepth, yT],
      [xR, yT],
      [xR, yB],
      [xL + tipDepth, yB],
      [xL, 0]
    ],
    r
  );
}

function buildSignpostSpec(w: number, h: number, dir: "left" | "right"): ShapeRenderSpec {
  const hw = w / 2;
  const hh = h / 2;
  const inset = Math.max(2.2, Math.min(w, h) * 0.11);
  return {
    bodyPath: signpostPath(hw, hh, dir, 0),
    accentPaths: [{ d: signpostPath(hw, hh, dir, inset), kind: "inner-frame", strokeWidthScale: 0.7 }]
  };
}

function buildNPointStarPath(outerR: number, points: number, innerRatio: number): string {
  const innerR = outerR * innerRatio;
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = (Math.cos(angle) * r).toFixed(2);
    const y = (Math.sin(angle) * r).toFixed(2);
    coords.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
  }
  coords.push("Z");
  return coords.join(" ");
}

function buildRoundedStarPath(
  outerR: number,
  points: number,
  innerRatio: number,
  cornerFactor: number
): string {
  const innerR = outerR * innerRatio;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    pts.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  return roundedPolygonPath(pts, outerR * cornerFactor);
}

function buildSparklePath(outerR: number): string {
  // 4-point concave cosmic sparkle star with graceful curves and spacious center
  const r = outerR;
  const c = outerR * 0.34;
  return [
    `M 0 ${(-r).toFixed(2)}`,
    `Q ${c.toFixed(2)} ${(-c).toFixed(2)} ${r.toFixed(2)} 0`,
    `Q ${c.toFixed(2)} ${c.toFixed(2)} 0 ${r.toFixed(2)}`,
    `Q ${(-c).toFixed(2)} ${c.toFixed(2)} ${(-r).toFixed(2)} 0`,
    `Q ${(-c).toFixed(2)} ${(-c).toFixed(2)} 0 ${(-r).toFixed(2)}`,
    "Z"
  ].join(" ");
}

function miniStarAt(cx: number, cy: number, r: number): string {
  const inner = r * 0.42;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = (cx + Math.cos(a) * rad).toFixed(2);
    const y = (cy + Math.sin(a) * rad).toFixed(2);
    pts.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

function buildStarOrbitSpec(w: number, h: number): ShapeRenderSpec {
  const hw = w / 2;
  const hh = h / 2;
  // Subtle interior oval for Soft / Solid fill behind text (no outer stroke — the tapered crescents form the frame)
  const rx = hw * 0.82;
  const ry = hh * 0.54;
  const bodyPath = `M ${(-rx).toFixed(2)} 0 A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${rx.toFixed(2)} 0 A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(-rx).toFixed(2)} 0 Z`;

  // Upper-right calligraphic tapered swoosh (outer arc + inner return arc)
  const topSwoosh = [
    `M ${(-hw * 0.56).toFixed(2)} ${(-hh * 0.36).toFixed(2)}`,
    `C ${(-hw * 0.14).toFixed(2)} ${(-hh * 0.72).toFixed(2)} ${(hw * 0.96).toFixed(2)} ${(-hh * 0.62).toFixed(2)} ${(hw * 0.96).toFixed(2)} ${(-hh * 0.08).toFixed(2)}`,
    `C ${(hw * 0.96).toFixed(2)} ${(hh * 0.24).toFixed(2)} ${(hw * 0.54).toFixed(2)} ${(hh * 0.38).toFixed(2)} ${(hw * 0.18).toFixed(2)} ${(hh * 0.38).toFixed(2)}`,
    `C ${(hw * 0.54).toFixed(2)} ${(hh * 0.28).toFixed(2)} ${(hw * 0.78).toFixed(2)} ${(hh * 0.12).toFixed(2)} ${(hw * 0.78).toFixed(2)} ${(-hh * 0.1).toFixed(2)}`,
    `C ${(hw * 0.78).toFixed(2)} ${(-hh * 0.48).toFixed(2)} ${(-hw * 0.08).toFixed(2)} ${(-hh * 0.56).toFixed(2)} ${(-hw * 0.56).toFixed(2)} ${(-hh * 0.36).toFixed(2)}`,
    "Z"
  ].join(" ");

  // Lower-left calligraphic tapered swoosh (mirror-balanced)
  const botSwoosh = [
    `M ${(-hw * 0.08).toFixed(2)} ${(-hh * 0.32).toFixed(2)}`,
    `C ${(-hw * 0.54).toFixed(2)} ${(-hh * 0.28).toFixed(2)} ${(-hw * 0.96).toFixed(2)} ${(-hh * 0.1).toFixed(2)} ${(-hw * 0.96).toFixed(2)} ${(hh * 0.16).toFixed(2)}`,
    `C ${(-hw * 0.96).toFixed(2)} ${(hh * 0.64).toFixed(2)} ${(hw * 0.14).toFixed(2)} ${(hh * 0.74).toFixed(2)} ${(hw * 0.68).toFixed(2)} ${(hh * 0.38).toFixed(2)}`,
    `C ${(hw * 0.12).toFixed(2)} ${(hh * 0.58).toFixed(2)} ${(-hw * 0.76).toFixed(2)} ${(hh * 0.5).toFixed(2)} ${(-hw * 0.76).toFixed(2)} ${(hh * 0.14).toFixed(2)}`,
    `C ${(-hw * 0.76).toFixed(2)} ${(-hh * 0.06).toFixed(2)} ${(-hw * 0.46).toFixed(2)} ${(-hh * 0.22).toFixed(2)} ${(-hw * 0.08).toFixed(2)} ${(-hh * 0.32).toFixed(2)}`,
    "Z"
  ].join(" ");

  // Scattered 5-point mini stars & stardust dots matching the reference cluster
  const u = Math.min(w, h);
  const stars = [
    // Upper-left cluster
    miniStarAt(-hw * 0.74, -hh * 0.36, Math.max(1.8, u * 0.11)),
    miniStarAt(-hw * 0.16, -hh * 0.76, Math.max(1.7, u * 0.105)),
    miniStarAt(-hw * 0.42, -hh * 0.68, Math.max(1.3, u * 0.075)),
    circlePath(-hw * 0.58, -hh * 0.58, Math.max(0.7, u * 0.032)),
    // Lower-right cluster
    miniStarAt(hw * 0.72, hh * 0.64, Math.max(1.8, u * 0.105)),
    miniStarAt(hw * 0.86, hh * 0.32, Math.max(1.3, u * 0.072)),
    miniStarAt(hw * 0.46, hh * 0.72, Math.max(1.15, u * 0.062)),
    // Lower-left accents
    miniStarAt(-hw * 0.28, hh * 0.78, Math.max(1.35, u * 0.075)),
    miniStarAt(-hw * 0.6, hh * 0.7, Math.max(1.15, u * 0.062)),
    circlePath(-hw * 0.8, hh * 0.56, Math.max(0.65, u * 0.03))
  ].join(" ");

  return {
    bodyPath,
    noBodyStroke: true,
    accentPaths: [{ d: `${topSwoosh} ${botSwoosh} ${stars}`, kind: "fill" }]
  };
}

function buildAlienSpec(w: number, h: number): ShapeRenderSpec {
  const hw = w / 2;
  const hh = h / 2;
  // Classic iconic alien head matching reference: smooth rounded dome tapering cleanly to rounded V-chin
  const bodyPath = [
    `M 0 ${(-hh * 0.96).toFixed(2)}`,
    `C ${(hw * 0.68).toFixed(2)} ${(-hh * 0.96).toFixed(2)} ${(hw * 0.96).toFixed(2)} ${(-hh * 0.46).toFixed(2)} ${(hw * 0.82).toFixed(2)} ${(hh * 0.12).toFixed(2)}`,
    `C ${(hw * 0.66).toFixed(2)} ${(hh * 0.62).toFixed(2)} ${(hw * 0.24).toFixed(2)} ${(hh * 0.96).toFixed(2)} 0 ${(hh * 0.96).toFixed(2)}`,
    `C ${(-hw * 0.24).toFixed(2)} ${(hh * 0.96).toFixed(2)} ${(-hw * 0.66).toFixed(2)} ${(hh * 0.62).toFixed(2)} ${(-hw * 0.82).toFixed(2)} ${(hh * 0.12).toFixed(2)}`,
    `C ${(-hw * 0.96).toFixed(2)} ${(-hh * 0.46).toFixed(2)} ${(-hw * 0.68).toFixed(2)} ${(-hh * 0.96).toFixed(2)} 0 ${(-hh * 0.96).toFixed(2)}`,
    "Z"
  ].join(" ");

  // Iconic large tilted almond eyes sweeping outward, positioned cleanly below the upper forehead text
  const leftEye = [
    `M ${(-hw * 0.68).toFixed(2)} ${(hh * 0.04).toFixed(2)}`,
    `Q ${(-hw * 0.22).toFixed(2)} ${(hh * 0.06).toFixed(2)} ${(-hw * 0.1).toFixed(2)} ${(hh * 0.46).toFixed(2)}`,
    `Q ${(-hw * 0.54).toFixed(2)} ${(hh * 0.48).toFixed(2)} ${(-hw * 0.68).toFixed(2)} ${(hh * 0.04).toFixed(2)}`,
    "Z"
  ].join(" ");
  const rightEye = [
    `M ${(hw * 0.68).toFixed(2)} ${(hh * 0.04).toFixed(2)}`,
    `Q ${(hw * 0.22).toFixed(2)} ${(hh * 0.06).toFixed(2)} ${(hw * 0.1).toFixed(2)} ${(hh * 0.46).toFixed(2)}`,
    `Q ${(hw * 0.54).toFixed(2)} ${(hh * 0.48).toFixed(2)} ${(hw * 0.68).toFixed(2)} ${(hh * 0.04).toFixed(2)}`,
    "Z"
  ].join(" ");

  return {
    bodyPath,
    accentPaths: [{ d: `${leftEye} ${rightEye}`, kind: "inner-fill" }]
  };
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  return [
    `M ${x + rad} ${y}`,
    `L ${x + w - rad} ${y}`,
    `Q ${x + w} ${y} ${x + w} ${y + rad}`,
    `L ${x + w} ${y + h - rad}`,
    `Q ${x + w} ${y + h} ${x + w - rad} ${y + h}`,
    `L ${x + rad} ${y + h}`,
    `Q ${x} ${y + h} ${x} ${y + h - rad}`,
    `L ${x} ${y + rad}`,
    `Q ${x} ${y} ${x + rad} ${y}`,
    "Z"
  ].join(" ");
}

function buildStarPath(outerR: number): string {
  // Classic 5-point pentagram star with straight horizontal side arms (golden ratio innerR)
  const points = 5;
  const innerR = outerR * 0.381966;
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const x = (Math.cos(angle) * r).toFixed(2);
    const y = (Math.sin(angle) * r).toFixed(2);
    coords.push(`${i === 0 ? "M" : "L"} ${x} ${y}`);
  }
  coords.push("Z");
  return coords.join(" ");
}

function buildCloudPath(w: number, h: number): string {
  // Classic flat-bottom 3-puff cloud silhouette (identical to the shape picker icon)
  if (w < 48) {
    return [
      "M -9 6",
      "C -13.5 6 -15.5 2.5 -14 -1",
      "C -13 -3.5 -10.5 -4.5 -8.5 -4",
      "C -7.5 -8 -3.5 -10 0.5 -9.5",
      "C 4.5 -9 7.5 -6.5 8 -3.5",
      "C 11.5 -3.5 14 -1 14 2",
      "C 14 4.8 11.8 6 9 6",
      "Z"
    ].join(" ");
  }

  // Scale the exact icon silhouette (bounds x in [-14.55, 14], y in [-9.62, 6]) to (w, h)
  const sx = (px: number) => (((px + 0.275) / 28.55) * w).toFixed(2);
  const sy = (py: number) => (((py + 1.81) / 15.62) * h).toFixed(2);

  return [
    `M ${sx(-9)} ${sy(6)}`,
    `C ${sx(-13.5)} ${sy(6)} ${sx(-15.5)} ${sy(2.5)} ${sx(-14)} ${sy(-1)}`,
    `C ${sx(-13)} ${sy(-3.5)} ${sx(-10.5)} ${sy(-4.5)} ${sx(-8.5)} ${sy(-4)}`,
    `C ${sx(-7.5)} ${sy(-8)} ${sx(-3.5)} ${sy(-10)} ${sx(0.5)} ${sy(-9.5)}`,
    `C ${sx(4.5)} ${sy(-9)} ${sx(7.5)} ${sy(-6.5)} ${sx(8)} ${sy(-3.5)}`,
    `C ${sx(11.5)} ${sy(-3.5)} ${sx(14)} ${sy(-1)} ${sx(14)} ${sy(2)}`,
    `C ${sx(14)} ${sy(4.8)} ${sx(11.8)} ${sy(6)} ${sx(9)} ${sy(6)}`,
    "Z"
  ].join(" ");
}

/**
 * Generates an SVG path for a branch between (x1, y1) and (x2, y2).
 * When style === "tapered", returns a filled polygon path that tapers organically
 * from `startWidth` at the parent down to `endWidth` at the child (MindNode signature look).
 */
export function buildBranchPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  style: BranchLineStyle,
  depth: number,
  isVertical: boolean,
  startWidthOverride?: number,
  endWidthOverride?: number
): { d: string; filled: boolean; strokeWidth: number; dashArray?: string } {
  let c1x: number;
  let c1y: number;
  let c2x: number;
  let c2y: number;

  if (isVertical) {
    const dy = (y2 - y1) * 0.52;
    c1x = x1;
    c1y = y1 + dy;
    c2x = x2;
    c2y = y2 - dy;
  } else {
    const dx = x2 - x1;
    c1x = x1 + dx * 0.5;
    c1y = y1;
    // Give the arrival handle extra horizontal sweep so steep vertical drops curve smoothly
    c2x = x2 - dx * 0.65;
    c2y = y2;
  }

  const baseStroke = Math.max(1.8, 4.4 - depth * 0.7);

  if (style === "dashed") {
    return {
      d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
      filled: false,
      strokeWidth: baseStroke,
      dashArray: "6 5"
    };
  }

  if (style === "uniform") {
    return {
      d: `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`,
      filled: false,
      strokeWidth: baseStroke
    };
  }

  // Tapered organic MindNode branch: sample cubic Bézier and offset normals
  const startHalf =
    startWidthOverride !== undefined
      ? startWidthOverride / 2
      : Math.max(2.0, (6.2 - depth * 1.1) / 2);
  const endHalf =
    endWidthOverride !== undefined
      ? endWidthOverride / 2
      : Math.max(0.9, (2.2 - depth * 0.25) / 2);
  const approxLen = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(36, Math.min(72, Math.ceil(approxLen / 7)));
  const upper: Array<[number, number]> = [];
  const lower: Array<[number, number]> = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const px =
      mt * mt * mt * x1 +
      3 * mt * mt * t * c1x +
      3 * mt * t * t * c2x +
      t * t * t * x2;
    const py =
      mt * mt * mt * y1 +
      3 * mt * mt * t * c1y +
      3 * mt * t * t * c2y +
      t * t * t * y2;

    // Derivative for tangent
    const tx =
      3 * mt * mt * (c1x - x1) +
      6 * mt * t * (c2x - c1x) +
      3 * t * t * (x2 - c2x);
    const ty =
      3 * mt * mt * (c1y - y1) +
      6 * mt * t * (c2y - c1y) +
      3 * t * t * (y2 - c2y);

    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    // Smooth ease-out taper
    const halfW = startHalf + (endHalf - startHalf) * Math.pow(t, 0.85);
    upper.push([px + nx * halfW, py + ny * halfW]);
    lower.push([px - nx * halfW, py - ny * halfW]);
  }

  const pts: string[] = [];
  pts.push(`M ${upper[0][0].toFixed(1)} ${upper[0][1].toFixed(1)}`);
  for (let i = 1; i < upper.length; i++) {
    pts.push(`L ${upper[i][0].toFixed(1)} ${upper[i][1].toFixed(1)}`);
  }
  for (let i = lower.length - 1; i >= 0; i--) {
    pts.push(`L ${lower[i][0].toFixed(1)} ${lower[i][1].toFixed(1)}`);
  }
  pts.push("Z");

  return {
    d: pts.join(" "),
    filled: true,
    strokeWidth: 0
  };
}

/**
 * Generates a curved quadratic Bézier cross-connection path + midpoint for label placement.
 */
export function buildConnectionPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { d: string; midX: number; midY: number } {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const curveOffset = Math.min(90, Math.max(32, dist * 0.22));
  const nx = -dy / dist;
  const ny = dx / dist;

  const cx = mx + nx * curveOffset;
  const cy = my + ny * curveOffset;

  // Quadratic midpoint at t = 0.5
  const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
  const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;

  return {
    d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`,
    midX,
    midY
  };
}

/**
 * Generates a crisp 90° orthogonal vertical elbow path (for Org Chart & Flowchart)
 * with subtle rounded corners and an ideal midpoint for edge labels.
 */
export function buildOrthogonalBranchPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  busY?: number
): { d: string; labelX: number; labelY: number } {
  const midY = busY ?? y1 + (y2 - y1) * 0.48;
  const dx = x2 - x1;

  if (Math.abs(dx) < 2) {
    return {
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      labelX: x1,
      labelY: (y1 + y2) / 2
    };
  }

  const signX = dx > 0 ? 1 : -1;
  const signY1 = midY >= y1 ? 1 : -1;
  const signY2 = y2 >= midY ? 1 : -1;
  const r = Math.min(
    8,
    Math.abs(dx) / 2,
    Math.abs(midY - y1) / 2,
    Math.abs(y2 - midY) / 2
  );

  const d = [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${(midY - signY1 * r).toFixed(1)}`,
    `Q ${x1.toFixed(1)} ${midY.toFixed(1)} ${(x1 + signX * r).toFixed(1)} ${midY.toFixed(1)}`,
    `L ${(x2 - signX * r).toFixed(1)} ${midY.toFixed(1)}`,
    `Q ${x2.toFixed(1)} ${midY.toFixed(1)} ${x2.toFixed(1)} ${(midY + signY2 * r).toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`
  ].join(" ");

  return {
    d,
    labelX: x2,
    labelY: midY + (y2 - midY) * 0.45
  };
}

/**
 * Generates a crisp 90° horizontal orthogonal elbow path (for Logic layout)
 * with subtle rounded corners and an ideal midpoint for edge labels.
 */
export function buildHorizontalOrthogonalBranchPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { d: string; labelX: number; labelY: number } {
  const midX = x1 + (x2 - x1) * 0.48;
  const dy = y2 - y1;

  if (Math.abs(dy) < 2) {
    return {
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      labelX: (x1 + x2) / 2,
      labelY: y1 - 10
    };
  }

  const signY = dy > 0 ? 1 : -1;
  const signX1 = midX >= x1 ? 1 : -1;
  const signX2 = x2 >= midX ? 1 : -1;
  const r = Math.min(
    8,
    Math.abs(dy) / 2,
    Math.abs(midX - x1) / 2,
    Math.abs(x2 - midX) / 2
  );

  const d = [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${(midX - signX1 * r).toFixed(1)} ${y1.toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y1.toFixed(1)} ${midX.toFixed(1)} ${(y1 + signY * r).toFixed(1)}`,
    `L ${midX.toFixed(1)} ${(y2 - signY * r).toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y2.toFixed(1)} ${(midX + signX2 * r).toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`
  ].join(" ");

  return {
    d,
    labelX: midX + (x2 - midX) * 0.48,
    labelY: y2 - 10
  };
}

/**
 * Generates a 90° orthogonal cross-connection path for Flowchart merges & loops.
 */
export function buildOrthogonalConnectionPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { d: string; midX: number; midY: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const r = 8;

  // If looping upward (target above source), route cleanly out to the right and back in
  if (dy < -16) {
    const outX = Math.max(x1, x2) + 56;
    const d = [
      `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
      `L ${(outX - r).toFixed(1)} ${y1.toFixed(1)}`,
      `Q ${outX.toFixed(1)} ${y1.toFixed(1)} ${outX.toFixed(1)} ${(y1 - r).toFixed(1)}`,
      `L ${outX.toFixed(1)} ${(y2 + r).toFixed(1)}`,
      `Q ${outX.toFixed(1)} ${y2.toFixed(1)} ${(outX - r).toFixed(1)} ${y2.toFixed(1)}`,
      `L ${x2.toFixed(1)} ${y2.toFixed(1)}`
    ].join(" ");
    return { d, midX: outX, midY: (y1 + y2) / 2 };
  }

  // Otherwise route down-over-down (or straight if aligned)
  if (Math.abs(dx) < 2) {
    return {
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      midX: x1,
      midY: (y1 + y2) / 2
    };
  }
  const res = buildOrthogonalBranchPath(x1, y1, x2, y2);
  return { d: res.d, midX: (x1 + x2) / 2, midY: y1 + dy * 0.48 };
}

/**
 * Generates a sleek curly-brace `{` connector grouping a parent's children on the right.
 */
export function buildBraceGroupPath(
  parentRightX: number,
  parentY: number,
  childLeftX: number,
  childYs: number[]
): string {
  if (childYs.length === 0) return "";
  if (childYs.length === 1) {
    const cy = childYs[0];
    const midX = (parentRightX + childLeftX) / 2;
    return `M ${parentRightX.toFixed(1)} ${parentY.toFixed(1)} C ${midX.toFixed(1)} ${parentY.toFixed(1)}, ${midX.toFixed(1)} ${cy.toFixed(1)}, ${childLeftX.toFixed(1)} ${cy.toFixed(1)}`;
  }

  const minY = Math.min(...childYs);
  const maxY = Math.max(...childYs);
  const span = childLeftX - parentRightX;
  const stemX = parentRightX + span * 0.34;
  const braceX = parentRightX + span * 0.54;
  const tickEndX = childLeftX - 4;
  const r = Math.min(12, Math.max(4, (maxY - minY) * 0.14), span * 0.22);

  const midY = Math.max(minY + r, Math.min(maxY - r, parentY));
  const parts: string[] = [
    // Short stem from parent edge to brace tip
    `M ${parentRightX.toFixed(1)} ${parentY.toFixed(1)} L ${stemX.toFixed(1)} ${midY.toFixed(1)}`,
    // Upper arm of '{'
    `M ${stemX.toFixed(1)} ${midY.toFixed(1)}`,
    `Q ${braceX.toFixed(1)} ${midY.toFixed(1)} ${braceX.toFixed(1)} ${(midY - r).toFixed(1)}`,
    `L ${braceX.toFixed(1)} ${(minY + r).toFixed(1)}`,
    `Q ${braceX.toFixed(1)} ${minY.toFixed(1)} ${tickEndX.toFixed(1)} ${minY.toFixed(1)}`,
    // Lower arm of '{'
    `M ${stemX.toFixed(1)} ${midY.toFixed(1)}`,
    `Q ${braceX.toFixed(1)} ${midY.toFixed(1)} ${braceX.toFixed(1)} ${(midY + r).toFixed(1)}`,
    `L ${braceX.toFixed(1)} ${(maxY - r).toFixed(1)}`,
    `Q ${braceX.toFixed(1)} ${maxY.toFixed(1)} ${tickEndX.toFixed(1)} ${maxY.toFixed(1)}`
  ];

  // Subtle horizontal ticks to intermediate children so every node clearly attaches
  for (const cy of childYs) {
    if (cy > minY + 4 && cy < maxY - 4) {
      parts.push(`M ${braceX.toFixed(1)} ${cy.toFixed(1)} L ${tickEndX.toFixed(1)} ${cy.toFixed(1)}`);
    }
  }

  return parts.join(" ");
}

/**
 * Crisp 16x16 SVG icon representing each Pure Node layout for the Layout dropdown & popover.
 */
export function appendLayoutIconSvg(parent: HTMLElement, layout: LayoutMode): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const addPath = (d: string, fill?: string) => {
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    if (fill) p.setAttribute("fill", fill);
    svg.appendChild(p);
  };
  const addRect = (x: number, y: number, w: number, h: number, rx = 1) => {
    const r = document.createElementNS(ns, "rect");
    r.setAttribute("x", String(x));
    r.setAttribute("y", String(y));
    r.setAttribute("width", String(w));
    r.setAttribute("height", String(h));
    r.setAttribute("rx", String(rx));
    svg.appendChild(r);
  };
  const addCircle = (cx: number, cy: number, rad: number, fill?: string) => {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("cx", String(cx));
    c.setAttribute("cy", String(cy));
    c.setAttribute("r", String(rad));
    if (fill) c.setAttribute("fill", fill);
    svg.appendChild(c);
  };

  switch (layout) {
    case "mindmap":
      addCircle(9, 9, 2.2);
      addPath("M 6.8 9 C 5 9 4.5 5.5 2.5 5.5 M 6.8 9 C 5 9 4.5 12.5 2.5 12.5");
      addPath("M 11.2 9 C 13 9 13.5 5.5 15.5 5.5 M 11.2 9 C 13 9 13.5 12.5 15.5 12.5");
      break;
    case "right":
      addRect(2, 7.2, 3.6, 3.6, 1);
      addPath("M 5.6 9 C 8.5 9 9 4.5 12 4.5 H 15.5 M 5.6 9 H 15.5 M 5.6 9 C 8.5 9 9 13.5 12 13.5 H 15.5");
      break;
    case "left":
      addRect(12.4, 7.2, 3.6, 3.6, 1);
      addPath("M 12.4 9 C 9.5 9 9 4.5 6 4.5 H 2.5 M 12.4 9 H 2.5 M 12.4 9 C 9.5 9 9 13.5 6 13.5 H 2.5");
      break;
    case "radial":
      addCircle(9, 9, 2.2);
      addPath("M 9 6.8 V 3 M 9 11.2 V 15 M 6.8 9 H 3 M 11.2 9 H 15 M 7.4 7.4 L 4.6 4.6 M 10.6 10.6 L 13.4 13.4");
      break;
    case "line":
      addRect(7, 7, 4, 4, 1.2);
      addPath("M 7 9 C 5.6 9 5.2 5.8 4 5.8 H 1.5 M 7 9 C 5.6 9 5.2 12.2 4 12.2 H 1.5");
      addPath("M 11 9 C 12.4 9 12.8 5.8 14 5.8 H 16.5 M 11 9 C 12.4 9 12.8 12.2 14 12.2 H 16.5");
      break;
    case "logic":
      addRect(2, 7.2, 3.6, 3.6, 0.8);
      addPath("M 5.6 9 H 9.2 M 9.2 4.5 V 13.5 M 9.2 4.5 H 15.5 M 9.2 9 H 15.5 M 9.2 13.5 H 15.5");
      break;
    case "vertical":
      addRect(6.5, 2, 5, 3.2, 1);
      addPath("M 9 5.2 C 9 9 4 8.5 4 12.5 M 9 5.2 V 12.5 M 9 5.2 C 9 9 14 8.5 14 12.5");
      addCircle(4, 14, 1.3);
      addCircle(9, 14, 1.3);
      addCircle(14, 14, 1.3);
      break;
    case "orgchart":
      addRect(6.5, 2, 5, 3.2, 0.8);
      addPath("M 9 5.2 V 8.8 M 3.8 8.8 H 14.2 M 3.8 8.8 V 12 M 9 8.8 V 12 M 14.2 8.8 V 12");
      addRect(2, 12, 3.6, 3.2, 0.7);
      addRect(7.2, 12, 3.6, 3.2, 0.7);
      addRect(12.4, 12, 3.6, 3.2, 0.7);
      break;
    case "flowchart":
      addRect(6.2, 1.8, 5.6, 3, 1.5);
      addPath("M 9 4.8 V 7 M 9 7 L 12 9.5 L 9 12 L 6 9.5 Z");
      addPath("M 6 9.5 H 3.5 V 13.8 M 12 9.5 H 14.5 V 13.8");
      addPath("M 2.3 12.8 L 3.5 14.4 L 4.7 12.8 M 13.3 12.8 L 14.5 14.4 L 15.7 12.8");
      break;
    case "timeline":
      addPath("M 2 9 H 16");
      addCircle(5, 9, 1.6, "currentColor");
      addCircle(10, 9, 1.6, "currentColor");
      addCircle(14, 9, 1.6, "currentColor");
      addPath("M 5 7.4 V 4.5 M 10 10.6 V 13.5 M 14 7.4 V 4.5");
      break;
    case "fishbone":
      addPath("M 2 9 H 13.5");
      addPath("M 13.5 6.5 L 16.2 9 L 13.5 11.5 Z");
      addPath("M 11.2 9 L 8.5 3.5 M 7 9 L 4.3 3.5 M 9.2 9 L 6.5 14.5 M 5 9 L 2.5 14.5");
      break;
    case "columns":
      addRect(2, 2.5, 4, 13, 1);
      addRect(7, 2.5, 4, 13, 1);
      addRect(12, 2.5, 4, 13, 1);
      addPath("M 2 6 H 6 M 7 6 H 11 M 12 6 H 16");
      break;
  }

  parent.appendChild(svg);
  return svg;
}

/**
 * Small SVG icon path for the Shape Picker in the Style Inspector (viewBox 0 0 36 22).
 */
export function appendShapePreviewSvg(parent: HTMLElement, shape: NodeShape): SVGSVGElement {
  const isSquare = isSquareRadialShape(shape);
  const pw = isSquare
    ? 20
    : shape === "oval"
      ? 16
      : shape === "space-alien"
        ? 17
        : shape === "triangle" || shape === "right-triangle"
          ? 20
          : shape === "parallelogram"
            ? 24
            : shape === "callout-oval" || shape === "callout-rect"
              ? 22
              : shape === "arrow-right" || shape === "arrow-double"
                ? 24
                : shape === "sign-yield" || shape === "sign-route" || shape === "sign-interstate"
                  ? 24
                  : 28;
  const ph = isSquare
    ? 20
    : shape === "oval"
      ? 8
      : shape === "rounded" ||
          shape === "pill" ||
          shape === "rectangle" ||
          shape === "hexagon" ||
          shape === "octagon" ||
          shape === "cloud" ||
          shape === "parallelogram" ||
          isLineShape(shape)
        ? 14
        : shape === "arrow-right" || shape === "arrow-double"
          ? 16
          : shape === "callout-oval" || shape === "callout-rect"
            ? 17
            : 18;
  const spec = buildNodeShapeSpec(shape, pw, ph);
  const isLine = isLineShape(shape);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-18 -12 36 24");
  svg.setAttribute("width", "32");
  svg.setAttribute("height", "21");
  svg.setAttribute("aria-hidden", "true");

  const appendAcc = (acc: ShapeAccentPath) => {
    const el = document.createElementNS(ns, "path");
    el.setAttribute("d", acc.d);
    if (acc.opacity !== undefined) el.setAttribute("opacity", String(acc.opacity));
    if (acc.dashArray) el.setAttribute("stroke-dasharray", acc.dashArray);
    if (acc.kind === "fill" || acc.kind === "inner-fill") {
      el.setAttribute("fill", "currentColor");
      el.setAttribute("stroke", "none");
    } else if (acc.kind === "cutout") {
      el.setAttribute("fill", "var(--background-primary, #ffffff)");
      el.setAttribute("stroke", "none");
    } else if (acc.kind === "cutout-stroke") {
      el.setAttribute("fill", "none");
      el.setAttribute("stroke", "var(--background-primary, #ffffff)");
      el.setAttribute("stroke-width", String(1.1 * (acc.strokeWidthScale ?? 1)));
      el.setAttribute("stroke-linecap", "round");
    } else if (acc.kind === "body-fill") {
      el.setAttribute("fill", "var(--background-primary, #ffffff)");
      el.setAttribute("stroke", "currentColor");
      el.setAttribute("stroke-width", String(1.3 * (acc.strokeWidthScale ?? 1)));
      el.setAttribute("stroke-linejoin", "round");
    } else {
      el.setAttribute("fill", "none");
      el.setAttribute("stroke", "currentColor");
      el.setAttribute("stroke-width", String(1.25 * (acc.strokeWidthScale ?? 1)));
      el.setAttribute("stroke-linecap", "round");
      el.setAttribute("stroke-linejoin", "round");
      if (acc.kind === "inner-frame") {
        el.setAttribute("stroke-opacity", "0.65");
      }
    }
    svg.appendChild(el);
  };

  if (spec.accentPaths) {
    for (const acc of spec.accentPaths) {
      if (acc.behind) appendAcc(acc);
    }
  }

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", spec.bodyPath);
  path.setAttribute("fill", isLine || spec.noBodyStroke ? "none" : "currentColor");
  path.setAttribute("fill-opacity", isLine || spec.noBodyStroke ? "0" : "0.14");
  path.setAttribute("stroke", spec.noBodyStroke ? "none" : "currentColor");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  if (shape === "line-dashed") {
    path.setAttribute("stroke-dasharray", "3.5 3.2");
  }
  svg.appendChild(path);

  if (spec.accentPaths) {
    for (const acc of spec.accentPaths) {
      if (!acc.behind) appendAcc(acc);
    }
  }

  parent.appendChild(svg);
  return svg;
}

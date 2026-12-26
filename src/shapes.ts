import { BranchLineStyle, LayoutMode, NodeShape } from "./types";

export interface ShapeDefinition {
  id: NodeShape;
  label: string;
}

export const NODE_SHAPES: ShapeDefinition[] = [
  // Row 1: Smooth & Rectangular
  { id: "rounded", label: "Rounded" },
  { id: "pill", label: "Pill" },
  { id: "rectangle", label: "Rectangle" },
  { id: "oval", label: "Oval" },
  // Row 2: Special & Organic
  { id: "circle", label: "Circle" },
  { id: "line", label: "Line" },
  { id: "star", label: "Star" },
  { id: "cloud", label: "Cloud" },
  // Row 3: Geometric Polygons
  { id: "diamond", label: "Diamond" },
  { id: "hexagon", label: "Hexagon" },
  { id: "honeycomb", label: "Honeycomb" },
  { id: "octagon", label: "Octagon" }
];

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
      return `M ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 Z`;
    }
    case "diamond": {
      return `M 0 ${-hh} L ${hw} 0 L 0 ${hh} L ${-hw} 0 Z`;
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
    case "line": {
      // MindNode-style clean underline under the node text
      return `M ${-hw} ${hh - 1} L ${hw} ${hh - 1}`;
    }
  }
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
  // For small preview icons, draw a classic unmistakable fluffy cloud silhouette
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

  // Smooth, fluffy MindNode-style scalloped cloud using true outward circular arcs
  const padX = Math.min(10, w * 0.16);
  const padY = Math.min(8, h * 0.22);
  const ix = Math.max(4, w / 2 - padX);
  const iy = Math.max(3, h / 2 - padY);
  const innerW = ix * 2;
  const innerH = iy * 2;

  const bumpsX = Math.max(3, Math.min(5, Math.round(innerW / 38)));
  const stepX = innerW / bumpsX;
  const rTop = (stepX * 0.58).toFixed(2);
  const rSide = Math.max(innerH * 0.58, stepX * 0.45).toFixed(2);

  const parts: string[] = [];
  parts.push(`M ${(-ix).toFixed(2)} ${(-iy).toFixed(2)}`);

  // Top fluffy lobes (left -> right)
  for (let i = 0; i < bumpsX; i++) {
    const xEnd = (-ix + (i + 1) * stepX).toFixed(2);
    parts.push(`A ${rTop} ${rTop} 0 0 1 ${xEnd} ${(-iy).toFixed(2)}`);
  }

  // Right rounded lobe
  parts.push(`A ${rSide} ${rSide} 0 0 1 ${ix.toFixed(2)} ${iy.toFixed(2)}`);

  // Bottom fluffy lobes (right -> left)
  for (let i = bumpsX - 1; i >= 0; i--) {
    const xEnd = (-ix + i * stepX).toFixed(2);
    parts.push(`A ${rTop} ${rTop} 0 0 1 ${xEnd} ${iy.toFixed(2)}`);
  }

  // Left rounded lobe
  parts.push(`A ${rSide} ${rSide} 0 0 1 ${(-ix).toFixed(2)} ${(-iy).toFixed(2)}`);
  parts.push("Z");
  return parts.join(" ");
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
  const pw =
    shape === "circle" || shape === "star" || shape === "honeycomb"
      ? 18
      : shape === "oval"
        ? 16
        : 26;
  const ph =
    shape === "circle" || shape === "star" || shape === "honeycomb"
      ? 18
      : shape === "oval"
        ? 8
        : shape === "diamond"
          ? 18
          : 14;
  const d = buildNodeShapePath(shape, pw, ph);
  const isLine = shape === "line";
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-18 -12 36 24");
  svg.setAttribute("width", "32");
  svg.setAttribute("height", "21");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", isLine ? "none" : "currentColor");
  path.setAttribute("fill-opacity", isLine ? "0" : "0.14");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  parent.appendChild(svg);
  return svg;
}

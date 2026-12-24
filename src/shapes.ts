import { BranchLineStyle, NodeShape } from "./types";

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
  isVertical: boolean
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
    const dx = (x2 - x1) * 0.52;
    c1x = x1 + dx;
    c1y = y1;
    c2x = x2 - dx;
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
  const startHalf = Math.max(2.0, (6.2 - depth * 1.1) / 2);
  const endHalf = Math.max(0.9, (2.2 - depth * 0.25) / 2);
  const steps = 16;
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

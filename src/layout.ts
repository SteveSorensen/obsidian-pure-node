import { LayoutMode, LayoutNodeBox, MindMapDocument, MindNode } from "./types";
import { ThemeVariant } from "./themes";

const H_GAP = 64;
const V_GAP = 18;
const VERTICAL_H_GAP = 28;
const VERTICAL_V_GAP = 64;
const MULTI_ROOT_GAP = 140;

function stripMarkdownForMeasure(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/_(.*?)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1");
}

export function measureNodeSize(node: MindNode, depth: number): { width: number; height: number } {
  const plain = stripMarkdownForMeasure(node.text || "Topic");
  const isRoot = depth === 0;
  const isMain = depth === 1;
  const charW = isRoot ? 9.4 : isMain ? 8.3 : 7.6;
  const lineH = isRoot ? 24 : isMain ? 21 : 19;
  const padX = isRoot ? 34 : isMain ? 26 : 20;
  const padY = isRoot ? 18 : isMain ? 14 : 10;
  const extraTask = node.isTask ? 22 : 0;
  const maxTextW = isRoot ? 260 : 230;

  const rawTextW = Math.max(36, plain.length * charW);
  const lines = Math.max(1, Math.ceil(rawTextW / maxTextW));
  const contentW = Math.min(maxTextW, rawTextW);
  const tagBonus = node.visualTags && node.visualTags.length > 0 ? 18 : 0;

  let width = Math.round(Math.max(isRoot ? 110 : 72, contentW + padX + extraTask));
  let height = Math.round(Math.max(isRoot ? 46 : 32, lines * lineH + padY + tagBonus));

  if (node.style.customWidth || node.style.customHeight) {
    const cw = Math.round(Math.max(56, node.style.customWidth ?? width));
    const ch = Math.round(Math.max(30, node.style.customHeight ?? height));
    if (node.style.shape === "circle" || node.style.shape === "star") {
      const d = Math.max(cw, ch);
      return { width: d, height: d };
    }
    return { width: cw, height: ch };
  }

  if (node.style.shape === "circle") {
    const d = Math.round(Math.max(width + 12, height + 16, isRoot ? 112 : 76));
    return { width: d, height: d };
  }
  if (node.style.shape === "star") {
    const d = Math.round(Math.max(width * 1.2, height * 2.1, isRoot ? 132 : 94));
    return { width: d, height: d };
  }
  if (node.style.shape === "cloud") {
    width += 18;
    height += 16;
  }

  return { width, height };
}

export function countDescendants(node: MindNode): number {
  let count = 0;
  for (const child of node.children) {
    count += 1 + countDescendants(child);
  }
  return count;
}

export function computeLayout(
  doc: MindMapDocument,
  theme: ThemeVariant
): { boxes: LayoutNodeBox[]; boxMap: Map<string, LayoutNodeBox> } {
  const boxes: LayoutNodeBox[] = [];
  const boxMap = new Map<string, LayoutNodeBox>();
  const sizeCache = new Map<string, { width: number; height: number }>();

  const getSize = (node: MindNode, depth: number) => {
    let s = sizeCache.get(node.id);
    if (!s) {
      s = measureNodeSize(node, depth);
      sizeCache.set(node.id, s);
    }
    return s;
  };

  let cursorY = 0;

  for (let rIdx = 0; rIdx < doc.roots.length; rIdx++) {
    const root = doc.roots[rIdx];
    const originX = root.rootPosition ? root.rootPosition.x : 0;
    const originY = root.rootPosition ? root.rootPosition.y : cursorY;

    const rootBoxes: LayoutNodeBox[] = [];

    if (doc.layout === "vertical") {
      layoutVerticalTree(root, originX, originY, theme, getSize, rootBoxes);
    } else if (doc.layout === "radial") {
      layoutRadialTree(root, originX, originY, theme, getSize, rootBoxes);
    } else {
      layoutHorizontalTree(root, doc.layout, originX, originY, theme, getSize, rootBoxes);
    }

    // Apply per-node manualOffset recursively (dragging a parent moves its subtree cleanly)
    const offsetById = new Map<string, { dx: number; dy: number }>();
    const accumulateOffsets = (node: MindNode, accDx: number, accDy: number) => {
      const dx = accDx + (node.manualOffset?.dx ?? 0);
      const dy = accDy + (node.manualOffset?.dy ?? 0);
      offsetById.set(node.id, { dx, dy });
      if (!node.collapsed) {
        for (const child of node.children) {
          accumulateOffsets(child, dx, dy);
        }
      }
    };
    accumulateOffsets(root, 0, 0);

    let maxY = originY;
    for (const box of rootBoxes) {
      const off = offsetById.get(box.node.id);
      if (off) {
        box.x += off.dx;
        box.y += off.dy;
      }
      boxes.push(box);
      boxMap.set(box.node.id, box);
      if (box.y + box.height / 2 > maxY) {
        maxY = box.y + box.height / 2;
      }
    }

    if (!root.rootPosition) {
      cursorY = maxY + MULTI_ROOT_GAP;
    }
  }

  return { boxes, boxMap };
}

function layoutHorizontalTree(
  root: MindNode,
  mode: LayoutMode,
  originX: number,
  originY: number,
  theme: ThemeVariant,
  getSize: (n: MindNode, d: number) => { width: number; height: number },
  out: LayoutNodeBox[]
): void {
  const rootSize = getSize(root, 0);
  const rootColor = root.style.branchColor || theme.rootBorder;

  out.push({
    node: root,
    parentId: null,
    rootId: root.id,
    depth: 0,
    x: originX,
    y: originY,
    width: rootSize.width,
    height: rootSize.height,
    color: rootColor,
    side: "center",
    hiddenCount: root.collapsed ? countDescendants(root) : 0
  });

  if (root.collapsed || root.children.length === 0) return;

  const rightChildren: Array<{ node: MindNode; color: string }> = [];
  const leftChildren: Array<{ node: MindNode; color: string }> = [];

  root.children.forEach((child, idx) => {
    const paletteColor = theme.branchPalette[idx % theme.branchPalette.length];
    const color = child.style.branchColor || paletteColor;

    let side: "left" | "right";
    if (mode === "right") {
      side = "right";
    } else if (mode === "left") {
      side = "left";
    } else {
      // Balanced MindNode mindmap layout: respect explicit side, otherwise alternate right/left
      side = child.side ?? (idx % 2 === 0 ? "right" : "left");
    }

    if (side === "right") {
      rightChildren.push({ node: child, color });
    } else {
      leftChildren.push({ node: child, color });
    }
  });

  const subtreeHeight = (node: MindNode, depth: number): number => {
    const s = getSize(node, depth);
    if (node.collapsed || node.children.length === 0) {
      return s.height;
    }
    let total = 0;
    for (let i = 0; i < node.children.length; i++) {
      total += subtreeHeight(node.children[i], depth + 1);
      if (i > 0) total += V_GAP;
    }
    return Math.max(s.height, total);
  };

  const placeSubtree = (
    node: MindNode,
    parentId: string,
    depth: number,
    side: "left" | "right",
    parentEdgeX: number,
    centerY: number,
    inheritedColor: string
  ) => {
    const s = getSize(node, depth);
    const color = node.style.branchColor || inheritedColor;
    const x =
      side === "right"
        ? parentEdgeX + H_GAP + s.width / 2
        : parentEdgeX - H_GAP - s.width / 2;

    out.push({
      node,
      parentId,
      rootId: root.id,
      depth,
      x,
      y: centerY,
      width: s.width,
      height: s.height,
      color,
      side,
      hiddenCount: node.collapsed ? countDescendants(node) : 0
    });

    if (node.collapsed || node.children.length === 0) return;

    const childHeights = node.children.map((c) => subtreeHeight(c, depth + 1));
    const totalH =
      childHeights.reduce((a, b) => a + b, 0) + V_GAP * (node.children.length - 1);
    let curY = centerY - totalH / 2;
    const edgeX = side === "right" ? x + s.width / 2 : x - s.width / 2;

    for (let i = 0; i < node.children.length; i++) {
      const ch = childHeights[i];
      placeSubtree(
        node.children[i],
        node.id,
        depth + 1,
        side,
        edgeX,
        curY + ch / 2,
        color
      );
      curY += ch + V_GAP;
    }
  };

  const placeSideGroup = (
    group: Array<{ node: MindNode; color: string }>,
    side: "left" | "right"
  ) => {
    if (group.length === 0) return;
    const heights = group.map((g) => subtreeHeight(g.node, 1));
    const totalH = heights.reduce((a, b) => a + b, 0) + (V_GAP + 10) * (group.length - 1);
    let curY = originY - totalH / 2;
    const edgeX = side === "right" ? originX + rootSize.width / 2 : originX - rootSize.width / 2;

    for (let i = 0; i < group.length; i++) {
      const h = heights[i];
      placeSubtree(
        group[i].node,
        root.id,
        1,
        side,
        edgeX,
        curY + h / 2,
        group[i].color
      );
      curY += h + V_GAP + 10;
    }
  };

  placeSideGroup(rightChildren, "right");
  placeSideGroup(leftChildren, "left");
}

function layoutVerticalTree(
  root: MindNode,
  originX: number,
  originY: number,
  theme: ThemeVariant,
  getSize: (n: MindNode, d: number) => { width: number; height: number },
  out: LayoutNodeBox[]
): void {
  const subtreeWidth = (node: MindNode, depth: number): number => {
    const s = getSize(node, depth);
    if (node.collapsed || node.children.length === 0) return s.width;
    let total = 0;
    for (let i = 0; i < node.children.length; i++) {
      total += subtreeWidth(node.children[i], depth + 1);
      if (i > 0) total += VERTICAL_H_GAP;
    }
    return Math.max(s.width, total);
  };

  const place = (
    node: MindNode,
    parentId: string | null,
    depth: number,
    centerX: number,
    topY: number,
    inheritedColor: string
  ) => {
    const s = getSize(node, depth);
    const y = topY + s.height / 2;
    const color = node.style.branchColor || inheritedColor;

    out.push({
      node,
      parentId,
      rootId: root.id,
      depth,
      x: centerX,
      y,
      width: s.width,
      height: s.height,
      color,
      side: "center",
      hiddenCount: node.collapsed ? countDescendants(node) : 0
    });

    if (node.collapsed || node.children.length === 0) return;

    const widths = node.children.map((c) => subtreeWidth(c, depth + 1));
    const totalW = widths.reduce((a, b) => a + b, 0) + VERTICAL_H_GAP * (node.children.length - 1);
    let curX = centerX - totalW / 2;
    const nextTopY = y + s.height / 2 + VERTICAL_V_GAP;

    for (let i = 0; i < node.children.length; i++) {
      const w = widths[i];
      const childColor =
        depth === 0
          ? node.children[i].style.branchColor || theme.branchPalette[i % theme.branchPalette.length]
          : color;
      place(node.children[i], node.id, depth + 1, curX + w / 2, nextTopY, childColor);
      curX += w + VERTICAL_H_GAP;
    }
  };

  place(root, null, 0, originX, originY - getSize(root, 0).height / 2, theme.rootBorder);
}

function layoutRadialTree(
  root: MindNode,
  originX: number,
  originY: number,
  theme: ThemeVariant,
  getSize: (n: MindNode, d: number) => { width: number; height: number },
  out: LayoutNodeBox[]
): void {
  const rootSize = getSize(root, 0);
  out.push({
    node: root,
    parentId: null,
    rootId: root.id,
    depth: 0,
    x: originX,
    y: originY,
    width: rootSize.width,
    height: rootSize.height,
    color: root.style.branchColor || theme.rootBorder,
    side: "center",
    hiddenCount: root.collapsed ? countDescendants(root) : 0
  });

  if (root.collapsed || root.children.length === 0) return;

  const weight = (node: MindNode): number => {
    if (node.collapsed || node.children.length === 0) return 1;
    return node.children.reduce((sum, c) => sum + weight(c), 0);
  };

  const placeRadial = (
    node: MindNode,
    parentId: string,
    depth: number,
    angleStart: number,
    angleEnd: number,
    radius: number,
    inheritedColor: string
  ) => {
    const midAngle = (angleStart + angleEnd) / 2;
    const s = getSize(node, depth);
    const x = originX + Math.cos(midAngle) * radius;
    const y = originY + Math.sin(midAngle) * radius;
    const color = node.style.branchColor || inheritedColor;
    const side: "left" | "right" = Math.cos(midAngle) >= 0 ? "right" : "left";

    out.push({
      node,
      parentId,
      rootId: root.id,
      depth,
      x,
      y,
      width: s.width,
      height: s.height,
      color,
      side,
      hiddenCount: node.collapsed ? countDescendants(node) : 0
    });

    if (node.collapsed || node.children.length === 0) return;

    const totalW = node.children.reduce((acc, c) => acc + weight(c), 0);
    const nextRadius = radius + Math.max(175, s.width * 0.85);
    let curAngle = angleStart;

    for (const child of node.children) {
      const span = ((angleEnd - angleStart) * weight(child)) / totalW;
      placeRadial(child, node.id, depth + 1, curAngle, curAngle + span, nextRadius, color);
      curAngle += span;
    }
  };

  const totalWeight = root.children.reduce((acc, c) => acc + weight(c), 0);
  let curAngle = -Math.PI / 2;
  const ring1Radius = Math.max(210, rootSize.width * 0.95);

  root.children.forEach((child, idx) => {
    const span = (Math.PI * 2 * weight(child)) / totalWeight;
    const color = child.style.branchColor || theme.branchPalette[idx % theme.branchPalette.length];
    placeRadial(child, root.id, 1, curAngle, curAngle + span, ring1Radius, color);
    curAngle += span;
  });
}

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

let measureCtx: CanvasRenderingContext2D | null = null;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx;
  if (typeof document === "undefined") return null;
  const c = createEl("canvas");
  measureCtx = c.getContext("2d");
  return measureCtx;
}

function measureWrappedText(
  text: string,
  font: string,
  maxWidth: number,
  fallbackCharW: number
): { width: number; lines: number } {
  const ctx = getMeasureCtx();
  const measureStr = (s: string): number =>
    ctx ? ctx.measureText(s).width : s.length * fallbackCharW;

  if (ctx) ctx.font = font;

  const paragraphs = text.split(/\r?\n/);
  let widest = 0;
  let totalLines = 0;

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      totalLines += 1;
      continue;
    }
    let curLine = "";
    for (const word of words) {
      const candidate = curLine ? `${curLine} ${word}` : word;
      const w = measureStr(candidate);
      if (curLine && w > maxWidth) {
        widest = Math.max(widest, measureStr(curLine));
        totalLines += 1;
        curLine = word;
      } else {
        curLine = candidate;
      }
    }
    if (curLine) {
      const cw = measureStr(curLine);
      if (cw > maxWidth) {
        totalLines += Math.ceil(cw / maxWidth);
        widest = Math.max(widest, maxWidth);
      } else {
        totalLines += 1;
        widest = Math.max(widest, cw);
      }
    }
  }

  return {
    width: Math.max(28, Math.ceil(widest)),
    lines: Math.max(1, totalLines)
  };
}

function getInterfaceFontFamily(): string {
  if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
    const ff = getComputedStyle(document.body).fontFamily;
    if (ff && ff.trim().length > 0) return ff;
  }
  return "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
}

export function measureNodeSize(
  node: MindNode,
  depth: number,
  cachedFontFamily?: string,
  extraWidth = 0
): { width: number; height: number } {
  const plain = stripMarkdownForMeasure(node.text || "Topic");
  const isRoot = depth === 0;
  const isMain = depth === 1;
  const family = cachedFontFamily ?? getInterfaceFontFamily();
  const font = isRoot ? `700 16px ${family}` : `500 13.5px ${family}`;
  const fallbackCharW = isRoot ? 8.8 : 7.3;
  const lineH = isRoot ? 22 : 18.5;
  const padX = isRoot ? 30 : isMain ? 24 : 20;
  const padY = isRoot ? 15 : isMain ? 12 : 10;
  const extraTask = node.isTask ? 24 : 0;
  const maxTextW = isRoot ? 250 : 220;

  const measured = measureWrappedText(plain, font, maxTextW, fallbackCharW);
  const tagBonus = node.visualTags && node.visualTags.length > 0 ? 18 : 0;

  // Add tiny 4px safety buffer so subpixel font variance never triggers unexpected wrap
  let width = Math.round(Math.max(isRoot ? 96 : 62, measured.width + padX + extraTask + extraWidth + 4));
  let height = Math.round(Math.max(isRoot ? 40 : 30, measured.lines * lineH + padY + tagBonus));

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
  if (node.style.shape === "diamond") {
    width = Math.round(Math.max(width * 1.42 + 24, 110));
    height = Math.round(Math.max(height * 1.55 + 22, 68));
  }
  if (node.style.shape === "honeycomb") {
    const d = Math.round(Math.max(width + 26, height + 30, isRoot ? 120 : 88));
    return { width: d, height: d };
  }
  if (node.style.shape === "cloud") {
    width += 18;
    height += 16;
  }

  return { width, height };
}

/**
 * Returns true if a node should be hidden when "Hide Completed Tasks" is active:
 * - Root nodes are never hidden.
 * - Completed tasks (`isTask && taskChecked`) are hidden; incomplete tasks stay visible.
 * - Non-task container nodes are hidden if they have children and every child is hidden
 *   (i.e. all tasks in that branch are complete).
 */
export function isNodeHiddenByCompletedFilter(
  node: MindNode,
  isRoot = false
): boolean {
  if (isRoot) return false;
  if (node.isTask) {
    return Boolean(node.taskChecked);
  }
  if (node.children.length === 0) return false;
  return node.children.every((child) => isNodeHiddenByCompletedFilter(child, false));
}

export function getVisibleChildren(
  node: MindNode,
  hideCompletedTasks: boolean
): MindNode[] {
  if (!hideCompletedTasks) return node.children;
  return node.children.filter((child) => !isNodeHiddenByCompletedFilter(child, false));
}

export function countDescendants(
  node: MindNode,
  hideCompletedTasks = false
): number {
  let count = 0;
  for (const child of getVisibleChildren(node, hideCompletedTasks)) {
    count += 1 + countDescendants(child, hideCompletedTasks);
  }
  return count;
}

export function getDocumentMaxDepth(roots: MindNode[]): number {
  let maxD = 1;
  const walk = (node: MindNode, level: number) => {
    if (level > maxD) maxD = level;
    for (const child of node.children) walk(child, level + 1);
  };
  for (const r of roots) walk(r, 1);
  return maxD;
}

export function computeLayout(
  doc: MindMapDocument,
  theme: ThemeVariant,
  expandedOverrideIds?: Set<string>,
  hideCompletedTasks = false,
  showBranchCounts = true
): { boxes: LayoutNodeBox[]; boxMap: Map<string, LayoutNodeBox> } {
  const boxes: LayoutNodeBox[] = [];
  const boxMap = new Map<string, LayoutNodeBox>();
  const sizeCache = new Map<string, { width: number; height: number }>();
  const hiddenCache = new Map<string, boolean>();
  const visibleChildrenCache = new Map<string, MindNode[]>();
  const descCountCache = new Map<string, number>();
  const fontFamily = getInterfaceFontFamily();
  const maxDepth = doc.maxDepth && doc.maxDepth > 0 ? doc.maxDepth : 0;

  const isHidden = (n: MindNode): boolean => {
    if (!hideCompletedTasks) return false;
    const cached = hiddenCache.get(n.id);
    if (cached !== undefined) return cached;
    let hidden = false;
    if (n.isTask) {
      hidden = Boolean(n.taskChecked);
    } else if (n.children.length > 0) {
      hidden = n.children.every((child) => isHidden(child));
    }
    hiddenCache.set(n.id, hidden);
    return hidden;
  };

  const getChildren = (n: MindNode): MindNode[] => {
    if (!hideCompletedTasks) return n.children;
    let kids = visibleChildrenCache.get(n.id);
    if (!kids) {
      kids = n.children.filter((child) => !isHidden(child));
      visibleChildrenCache.set(n.id, kids);
    }
    return kids;
  };

  const countVisible = (n: MindNode): number => {
    const cached = descCountCache.get(n.id);
    if (cached !== undefined) return cached;
    let count = 0;
    for (const child of getChildren(n)) {
      count += 1 + countVisible(child);
    }
    descCountCache.set(n.id, count);
    return count;
  };

  // Build set of all node IDs inside any explicitly expanded branch override
  const unclippedIds = new Set<string>();
  if (expandedOverrideIds && expandedOverrideIds.size > 0) {
    const markSubtree = (n: MindNode, active: boolean) => {
      const nextActive = active || expandedOverrideIds.has(n.id);
      if (nextActive) unclippedIds.add(n.id);
      for (const c of getChildren(n)) markSubtree(c, nextActive);
    };
    for (const r of doc.roots) markSubtree(r, false);
  }

  const isFolded = (node: MindNode, depth: number): boolean => {
    if (node.collapsed) return true;
    if (maxDepth > 0 && depth + 1 >= maxDepth && !unclippedIds.has(node.id)) return true;
    return false;
  };

  const getSize = (node: MindNode, depth: number) => {
    let s = sizeCache.get(node.id);
    if (!s) {
      const hasCountBadge =
        showBranchCounts && depth > 0 && isFolded(node, depth) && getChildren(node).length > 0;
      s = measureNodeSize(node, depth, fontFamily, hasCountBadge ? 24 : 0);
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
      layoutVerticalTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else if (doc.layout === "radial") {
      layoutRadialTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else if (doc.layout === "timeline") {
      layoutTimelineTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else {
      layoutHorizontalTree(root, doc.layout, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    }

    // Apply per-node manualOffset recursively (dragging a parent moves its subtree cleanly)
    const offsetById = new Map<string, { dx: number; dy: number }>();
    const accumulateOffsets = (node: MindNode, depth: number, accDx: number, accDy: number) => {
      const dx = accDx + (node.manualOffset?.dx ?? 0);
      const dy = accDy + (node.manualOffset?.dy ?? 0);
      offsetById.set(node.id, { dx, dy });
      if (!isFolded(node, depth)) {
        for (const child of getChildren(node)) {
          accumulateOffsets(child, depth + 1, dx, dy);
        }
      }
    };
    accumulateOffsets(root, 0, 0, 0);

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
  isFolded: (n: MindNode, d: number) => boolean,
  getChildren: (n: MindNode) => MindNode[],
  countVisible: (n: MindNode) => number,
  out: LayoutNodeBox[]
): void {
  const rootSize = getSize(root, 0);
  const rootColor = root.style.branchColor || theme.rootBorder;
  const rootFolded = isFolded(root, 0);
  const rootChildren = getChildren(root);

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
    hiddenCount: rootFolded ? countVisible(root) : 0
  });

  if (rootFolded || rootChildren.length === 0) return;

  const rightChildren: Array<{ node: MindNode; color: string }> = [];
  const leftChildren: Array<{ node: MindNode; color: string }> = [];

  rootChildren.forEach((child, idx) => {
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

  const subtreeHeightCache = new Map<string, number>();
  const subtreeHeight = (node: MindNode, depth: number): number => {
    const cached = subtreeHeightCache.get(node.id);
    if (cached !== undefined) return cached;
    const s = getSize(node, depth);
    const ownH = s.height + (node.style.halo ? 20 : 0);
    const kids = getChildren(node);
    if (isFolded(node, depth) || kids.length === 0) {
      subtreeHeightCache.set(node.id, ownH);
      return ownH;
    }
    let total = 0;
    for (let i = 0; i < kids.length; i++) {
      total += subtreeHeight(kids[i], depth + 1);
      if (i > 0) total += V_GAP;
    }
    const res = Math.max(ownH, total);
    subtreeHeightCache.set(node.id, res);
    return res;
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

    const folded = isFolded(node, depth);
    const kids = getChildren(node);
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
      hiddenCount: folded ? countVisible(node) : 0
    });

    if (folded || kids.length === 0) return;

    const childHeights = kids.map((c) => subtreeHeight(c, depth + 1));
    const totalH =
      childHeights.reduce((a, b) => a + b, 0) + V_GAP * (kids.length - 1);
    let curY = centerY - totalH / 2;
    const edgeX = side === "right" ? x + s.width / 2 : x - s.width / 2;

    for (let i = 0; i < kids.length; i++) {
      const ch = childHeights[i];
      placeSubtree(
        kids[i],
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
  isFolded: (n: MindNode, d: number) => boolean,
  getChildren: (n: MindNode) => MindNode[],
  countVisible: (n: MindNode) => number,
  out: LayoutNodeBox[]
): void {
  const subtreeWidthCache = new Map<string, number>();
  const subtreeWidth = (node: MindNode, depth: number): number => {
    const cached = subtreeWidthCache.get(node.id);
    if (cached !== undefined) return cached;
    const s = getSize(node, depth);
    const ownW = s.width + (node.style.halo ? 20 : 0);
    const kids = getChildren(node);
    if (isFolded(node, depth) || kids.length === 0) {
      subtreeWidthCache.set(node.id, ownW);
      return ownW;
    }
    let total = 0;
    for (let i = 0; i < kids.length; i++) {
      total += subtreeWidth(kids[i], depth + 1);
      if (i > 0) total += VERTICAL_H_GAP;
    }
    const res = Math.max(ownW, total);
    subtreeWidthCache.set(node.id, res);
    return res;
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
    const folded = isFolded(node, depth);
    const kids = getChildren(node);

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
      hiddenCount: folded ? countVisible(node) : 0
    });

    if (folded || kids.length === 0) return;

    const widths = kids.map((c) => subtreeWidth(c, depth + 1));
    const totalW = widths.reduce((a, b) => a + b, 0) + VERTICAL_H_GAP * (kids.length - 1);
    let curX = centerX - totalW / 2;
    const nextTopY = y + s.height / 2 + VERTICAL_V_GAP;

    for (let i = 0; i < kids.length; i++) {
      const w = widths[i];
      const childColor =
        depth === 0
          ? kids[i].style.branchColor || theme.branchPalette[i % theme.branchPalette.length]
          : color;
      place(kids[i], node.id, depth + 1, curX + w / 2, nextTopY, childColor);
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
  isFolded: (n: MindNode, d: number) => boolean,
  getChildren: (n: MindNode) => MindNode[],
  countVisible: (n: MindNode) => number,
  out: LayoutNodeBox[]
): void {
  const rootSize = getSize(root, 0);
  const rootFolded = isFolded(root, 0);
  const rootChildren = getChildren(root);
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
    hiddenCount: rootFolded ? countVisible(root) : 0
  });

  if (rootFolded || rootChildren.length === 0) return;

  const weightCache = new Map<string, number>();
  const weight = (node: MindNode, depth: number): number => {
    const cached = weightCache.get(node.id);
    if (cached !== undefined) return cached;
    const kids = getChildren(node);
    const res = isFolded(node, depth) || kids.length === 0
      ? 1
      : kids.reduce((sum, c) => sum + weight(c, depth + 1), 0);
    weightCache.set(node.id, res);
    return res;
  };

  interface RadialPending {
    node: MindNode;
    parentId: string;
    depth: number;
    midAngle: number;
    width: number;
    height: number;
    color: string;
    side: "left" | "right";
    hiddenCount: number;
  }

  const byDepth = new Map<number, RadialPending[]>();
  let maxDepth = 0;

  const collectRadial = (
    node: MindNode,
    parentId: string,
    depth: number,
    angleStart: number,
    angleEnd: number,
    inheritedColor: string
  ) => {
    const midAngle = (angleStart + angleEnd) / 2;
    const s = getSize(node, depth);
    const color = node.style.branchColor || inheritedColor;
    const side: "left" | "right" = Math.cos(midAngle) >= 0 ? "right" : "left";
    const folded = isFolded(node, depth);
    const kids = getChildren(node);

    if (depth > maxDepth) maxDepth = depth;
    let bucket = byDepth.get(depth);
    if (!bucket) {
      bucket = [];
      byDepth.set(depth, bucket);
    }
    bucket.push({
      node,
      parentId,
      depth,
      midAngle,
      width: s.width,
      height: s.height,
      color,
      side,
      hiddenCount: folded ? countVisible(node) : 0
    });

    if (folded || kids.length === 0) return;

    const totalW = kids.reduce((acc, c) => acc + weight(c, depth + 1), 0);
    let curAngle = angleStart;

    for (const child of kids) {
      const span = ((angleEnd - angleStart) * weight(child, depth + 1)) / totalW;
      collectRadial(child, node.id, depth + 1, curAngle, curAngle + span, color);
      curAngle += span;
    }
  };

  const totalWeight = rootChildren.reduce((acc, c) => acc + weight(c, 1), 0);
  let curAngle = -Math.PI / 2;

  rootChildren.forEach((child, idx) => {
    const span = (Math.PI * 2 * weight(child, 1)) / totalWeight;
    const color = child.style.branchColor || theme.branchPalette[idx % theme.branchPalette.length];
    collectRadial(child, root.id, 1, curAngle, curAngle + span, color);
    curAngle += span;
  });

  const RADIAL_PAD = 18;
  const ringRadius: number[] = [0];
  const radialExtent = (w: number, h: number, angle: number): number =>
    Math.abs(Math.cos(angle)) * (w / 2) + Math.abs(Math.sin(angle)) * (h / 2);

  for (let d = 1; d <= maxDepth; d++) {
    const items = byDepth.get(d) ?? [];
    let r: number;
    if (d === 1) {
      r = Math.max(210, rootSize.width * 0.95);
    } else {
      const prevItems = byDepth.get(d - 1) ?? [];
      const maxPrevExt = prevItems.reduce(
        (m, it) => Math.max(m, radialExtent(it.width, it.height, it.midAngle)),
        0
      );
      const maxCurrExt = items.reduce(
        (m, it) => Math.max(m, radialExtent(it.width, it.height, it.midAngle)),
        0
      );
      r = ringRadius[d - 1] + Math.max(175, maxPrevExt + maxCurrExt + 36);
    }

    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        const dCos = Math.abs(Math.cos(a.midAngle) - Math.cos(b.midAngle));
        const dSin = Math.abs(Math.sin(a.midAngle) - Math.sin(b.midAngle));
        const reqX = dCos > 1e-4 ? ((a.width + b.width) / 2 + RADIAL_PAD) / dCos : Infinity;
        const reqY = dSin > 1e-4 ? ((a.height + b.height) / 2 + RADIAL_PAD) / dSin : Infinity;
        const needed = Math.min(reqX, reqY);
        if (Number.isFinite(needed) && needed > r) {
          r = needed;
        }
      }
    }

    ringRadius[d] = r;

    for (const item of items) {
      out.push({
        node: item.node,
        parentId: item.parentId,
        rootId: root.id,
        depth: item.depth,
        x: originX + Math.cos(item.midAngle) * r,
        y: originY + Math.sin(item.midAngle) * r,
        width: item.width,
        height: item.height,
        color: item.color,
        side: item.side,
        hiddenCount: item.hiddenCount
      });
    }
  }
}

function layoutTimelineTree(
  root: MindNode,
  originX: number,
  originY: number,
  theme: ThemeVariant,
  getSize: (n: MindNode, d: number) => { width: number; height: number },
  isFolded: (n: MindNode, d: number) => boolean,
  getChildren: (n: MindNode) => MindNode[],
  countVisible: (n: MindNode) => number,
  out: LayoutNodeBox[]
): void {
  const rootSize = getSize(root, 0);
  const rootFolded = isFolded(root, 0);
  const milestones = getChildren(root);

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
    hiddenCount: rootFolded ? countVisible(root) : 0
  });

  if (rootFolded || milestones.length === 0) return;

  const subtreeWidthCache = new Map<string, number>();
  const subtreeWidth = (node: MindNode, depth: number): number => {
    const cached = subtreeWidthCache.get(node.id);
    if (cached !== undefined) return cached;
    const s = getSize(node, depth);
    const kids = getChildren(node);
    if (isFolded(node, depth) || kids.length === 0) {
      subtreeWidthCache.set(node.id, s.width);
      return s.width;
    }
    let total = 0;
    for (let i = 0; i < kids.length; i++) {
      total += subtreeWidth(kids[i], depth + 1);
      if (i > 0) total += 20;
    }
    const res = Math.max(s.width, total);
    subtreeWidthCache.set(node.id, res);
    return res;
  };

  const placeSubBranch = (
    node: MindNode,
    parentId: string,
    depth: number,
    centerX: number,
    edgeY: number,
    dir: -1 | 1,
    inheritedColor: string
  ) => {
    const s = getSize(node, depth);
    const y = dir === -1 ? edgeY - 36 - s.height / 2 : edgeY + 36 + s.height / 2;
    const color = node.style.branchColor || inheritedColor;
    const folded = isFolded(node, depth);
    const kids = getChildren(node);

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
      hiddenCount: folded ? countVisible(node) : 0
    });

    if (folded || kids.length === 0) return;

    const widths = kids.map((c) => subtreeWidth(c, depth + 1));
    const totalW = widths.reduce((a, b) => a + b, 0) + 20 * (kids.length - 1);
    let curX = centerX - totalW / 2;
    const nextEdgeY = dir === -1 ? y - s.height / 2 : y + s.height / 2;
    for (let i = 0; i < kids.length; i++) {
      const w = widths[i];
      placeSubBranch(kids[i], node.id, depth + 1, curX + w / 2, nextEdgeY, dir, color);
      curX += w + 20;
    }
  };

  let curX = originX + rootSize.width / 2 + 76;
  const WAVE_OFFSET = 78;

  milestones.forEach((m, idx) => {
    const ms = getSize(m, 1);
    const subW = subtreeWidth(m, 1);
    const slotW = Math.max(ms.width, subW * 0.72, 130);
    const centerX = curX + slotW / 2;
    const dir: -1 | 1 = idx % 2 === 0 ? -1 : 1;
    const centerY = originY + dir * WAVE_OFFSET;
    const color = m.style.branchColor || theme.branchPalette[idx % theme.branchPalette.length];
    const folded = isFolded(m, 1);
    const kids = getChildren(m);

    out.push({
      node: m,
      parentId: root.id,
      rootId: root.id,
      depth: 1,
      x: centerX,
      y: centerY,
      width: ms.width,
      height: ms.height,
      color,
      side: dir === -1 ? "right" : "left",
      hiddenCount: folded ? countVisible(m) : 0
    });

    if (!folded && kids.length > 0) {
      const widths = kids.map((c) => subtreeWidth(c, 2));
      const totalW = widths.reduce((a, b) => a + b, 0) + 20 * (kids.length - 1);
      let childX = centerX - totalW / 2;
      const edgeY = dir === -1 ? centerY - ms.height / 2 : centerY + ms.height / 2;
      for (let i = 0; i < kids.length; i++) {
        const w = widths[i];
        placeSubBranch(kids[i], m.id, 2, childX + w / 2, edgeY, dir, color);
        childX += w + 20;
      }
    }

    curX += slotW + 44;
  });
}

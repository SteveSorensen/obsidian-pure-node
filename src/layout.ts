import { LayoutMode, LayoutNodeBox, MindMapDocument, MindNode } from "./types";
import { ThemeVariant, resolveMapFontStack } from "./themes";
import { isFullSunShape, isSquareRadialShape } from "./shapes";

const H_GAP = 64;
const V_GAP = 18;
const VERTICAL_H_GAP = 28;
const VERTICAL_V_GAP = 64;
const MULTI_ROOT_GAP = 88;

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
  // Canvas 2D measureText slightly under-reports DOM glyph widths (kerning, weight,
  // macOS/iPadOS font smoothing, playful fonts), so apply a 1.08x safety multiplier.
  const measureStr = (s: string): number =>
    ctx ? ctx.measureText(s).width * 1.08 : s.length * fallbackCharW * 1.08;

  if (ctx) {
    // Canvas 2D silently ignores ctx.font if it contains CSS var(...)
    ctx.font = font.includes("var(") ? font.replace(/var\([^)]+\)/g, "sans-serif") : font;
  }

  const paragraphs = text.split(/\r?\n/);
  let widest = 0;
  let totalLines = 0;

  const commitLine = (line: string) => {
    const lw = measureStr(line);
    if (lw > maxWidth) {
      totalLines += Math.ceil(lw / maxWidth);
      widest = Math.max(widest, maxWidth);
    } else {
      totalLines += 1;
      widest = Math.max(widest, lw);
    }
  };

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
        commitLine(curLine);
        curLine = word;
      } else {
        curLine = candidate;
      }
    }
    if (curLine) {
      commitLine(curLine);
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

function hasDescendantTasks(node: MindNode): boolean {
  for (const child of node.children) {
    if (child.isTask || hasDescendantTasks(child)) return true;
  }
  return false;
}

export function measureNodeSize(
  node: MindNode,
  depth: number,
  cachedFontFamily?: string,
  extraWidth = 0,
  forceLine = false
): { width: number; height: number } {
  const plain = stripMarkdownForMeasure(node.text || "Topic");
  const isRoot = depth === 0;
  const isMain = depth === 1;
  const family = cachedFontFamily ?? getInterfaceFontFamily();
  const font = isRoot ? `700 16px ${family}` : `500 13.5px ${family}`;
  const fallbackCharW = isRoot ? 8.8 : 7.3;
  const lineH = isRoot ? 22.5 : 20.5;
  const padX = isRoot ? 30 : isMain ? 24 : 20;
  const padY = isRoot ? 16 : 14;
  const extraTask =
    !node.style.hideTaskIndicator && (node.isTask || hasDescendantTasks(node)) ? 26 : 0;
  const maxTextW = isRoot ? 250 : 220;

  const measured = measureWrappedText(plain, font, maxTextW, fallbackCharW);
  const tagBonus = node.visualTags && node.visualTags.length > 0 ? 18 : 0;

  const sticker = node.style.sticker;
  const isIconOnly = Boolean(sticker && sticker.value.trim().length > 0 && sticker.hideText);

  let width: number;
  let height: number;

  if (isIconOnly && sticker) {
    const stickerSize = Math.max(
      14,
      Math.min(84, sticker.size ?? (sticker.type === "emoji" ? 32 : 28))
    );
    const iconPadX = isRoot ? 26 : 20;
    const iconPadY = isRoot ? 22 : 16;
    width = Math.round(Math.max(isRoot ? 56 : 44, stickerSize + iconPadX + extraTask + extraWidth));
    height = Math.round(Math.max(isRoot ? 52 : 40, stickerSize + iconPadY + tagBonus));
  } else {
    // Generous horizontal buffer prevents unexpected extra DOM line-wraps near maxTextW
    width = Math.round(Math.max(isRoot ? 96 : 62, measured.width + padX + extraTask + extraWidth + 12));
    height = Math.round(Math.max(isRoot ? 40 : 32, measured.lines * lineH + padY + tagBonus));

    if (sticker && sticker.value.trim().length > 0) {
      const stickerSize = Math.max(14, Math.min(84, sticker.size ?? (sticker.type === "emoji" ? 28 : 24)));
      const pos = sticker.position ?? "above";
      if (pos === "above" || pos === "below") {
        height += Math.round(stickerSize + 8);
        width = Math.max(width, Math.round(stickerSize + padX + 8));
      } else {
        width += Math.round(stickerSize + 10);
        height = Math.max(height, Math.round(stickerSize + padY + 4));
      }
    }
  }

  const effShape = forceLine && depth > 0 ? "line" : node.style.shape;

  if (node.style.customWidth || node.style.customHeight) {
    const cw = Math.round(Math.max(56, node.style.customWidth ?? width));
    const ch = Math.round(Math.max(30, node.style.customHeight ?? height));
    if (effShape && isSquareRadialShape(effShape)) {
      const d = Math.max(cw, ch);
      return { width: d, height: d };
    }
    return { width: cw, height: ch };
  }

  if (effShape === "circle") {
    const d = Math.round(Math.max(width + 12, height + 16, isRoot ? 112 : 76));
    return { width: d, height: d };
  }
  if (effShape === "pentagon") {
    const d = Math.round(Math.max(width * 1.38 + 24, height * 1.65 + 24, isRoot ? 132 : 96));
    return { width: d, height: d };
  }
  if (effShape === "triangle") {
    return {
      width: Math.round(Math.max(width * 1.68 + 38, isRoot ? 156 : 118)),
      height: Math.round(Math.max(height * 2.15 + 34, isRoot ? 118 : 88))
    };
  }
  if (effShape === "right-triangle") {
    return {
      width: Math.round(Math.max(width * 1.78 + 40, isRoot ? 164 : 126)),
      height: Math.round(Math.max(height * 2.15 + 34, isRoot ? 118 : 88))
    };
  }
  if (effShape === "parallelogram") {
    return {
      width: Math.round(Math.max(width + 42, isRoot ? 138 : 104)),
      height: Math.round(Math.max(height + 10, isRoot ? 52 : 38))
    };
  }
  if (effShape === "arrow-right") {
    return {
      width: Math.round(Math.max(width * 1.36 + 44, isRoot ? 168 : 132)),
      height: Math.round(Math.max(height * 1.75 + 22, isRoot ? 80 : 62))
    };
  }
  if (effShape === "arrow-double") {
    return {
      width: Math.round(Math.max(width * 1.5 + 56, isRoot ? 182 : 144)),
      height: Math.round(Math.max(height * 1.75 + 22, isRoot ? 80 : 62))
    };
  }
  if (effShape === "callout-oval") {
    return {
      width: Math.round(Math.max(width + 34, isRoot ? 136 : 104)),
      height: Math.round(Math.max(height + 30, isRoot ? 78 : 60))
    };
  }
  if (effShape === "callout-rect") {
    return {
      width: Math.round(Math.max(width + 36, isRoot ? 136 : 104)),
      height: Math.round(Math.max(height + 16, isRoot ? 60 : 44))
    };
  }
  if (effShape && isFullSunShape(effShape)) {
    // Size the inner center disc (~54% of outer diameter) to comfortably enclose text/icon
    const discD = Math.max(width + 16, height + 18, isRoot ? 104 : 74);
    const d = Math.round(discD / 0.54);
    return { width: d, height: d };
  }
  if (effShape === "star-badge") {
    const d = Math.round(Math.max(width * 1.65 + 26, height * 2.1 + 26, isRoot ? 156 : 112));
    return { width: d, height: d };
  }
  if (effShape === "moon-clouds") {
    return {
      width: Math.round(Math.max(width + 44, isRoot ? 186 : 146)),
      height: Math.round(Math.max(height + 86, isRoot ? 136 : 112))
    };
  }
  if (effShape === "sun-sunrise") {
    return {
      width: Math.round(Math.max(width * 1.52 + 32, isRoot ? 168 : 122)),
      height: Math.round(Math.max(height * 1.7 + 26, isRoot ? 112 : 84))
    };
  }
  if (effShape === "space-star-rounded") {
    const innerW = Math.max(28, width - (isRoot ? 14 : 10));
    const innerH = Math.max(18, height - (isRoot ? 12 : 8));
    const d = Math.round(
      Math.max(innerW * 1.44 + innerH * 1.85, height * 2.25, isRoot ? 140 : 98)
    );
    return { width: d, height: d };
  }
  if (effShape === "space-star-6" || effShape === "space-starburst") {
    const discD = Math.max(width + 14, height + 18, isRoot ? 104 : 74);
    const d = Math.round(discD / 0.6);
    return { width: d, height: d };
  }
  if (effShape === "space-orbit" || effShape === "space-solar") {
    return {
      width: Math.round(Math.max(width * 1.6 + 56, isRoot ? 196 : 154)),
      height: Math.round(Math.max(height * 2.25 + 48, isRoot ? 132 : 104))
    };
  }
  if (effShape === "space-sparkle") {
    const d = Math.round(Math.max(width * 1.65 + 24, height * 2.1 + 24, isRoot ? 146 : 104));
    return { width: d, height: d };
  }
  if (effShape === "space-planet") {
    const discD = Math.max(width + 16, height + 20, isRoot ? 106 : 76);
    return {
      width: Math.round(discD * 1.85),
      height: Math.round(discD * 1.2)
    };
  }
  if (effShape === "space-rocket") {
    const rw = Math.round(Math.max(width * 1.68 + 58, isRoot ? 228 : 188));
    const rh = Math.round(Math.max(height * 3.1 + 116, rw * 1.04, isRoot ? 242 : 204));
    return { width: rw, height: rh };
  }
  if (effShape === "space-ufo" || effShape === "space-saucer") {
    return {
      width: Math.round(Math.max(width * 2.2 + 58, isRoot ? 226 : 184)),
      height: Math.round(Math.max(height * 2.35 + 56, isRoot ? 148 : 122))
    };
  }
  if (effShape === "space-alien") {
    return {
      width: Math.round(Math.max(width * 1.18 + 26, isRoot ? 118 : 88)),
      height: Math.round(Math.max(height * 2.18 + 54, isRoot ? 162 : 124))
    };
  }
  if (effShape === "sign-stop") {
    const d = Math.round(Math.max(width + 28, height + 28, isRoot ? 128 : 96));
    return { width: d, height: d };
  }
  if (effShape === "sign-yield") {
    return {
      width: Math.round(Math.max(width * 2.5 + 64, isRoot ? 214 : 176)),
      height: Math.round(Math.max(height * 2.35 + 48, isRoot ? 154 : 124))
    };
  }
  if (effShape === "sign-warning") {
    return {
      width: Math.round(Math.max(width * 1.65 + 44, isRoot ? 174 : 136)),
      height: Math.round(Math.max(height * 2.0 + 40, isRoot ? 128 : 98))
    };
  }
  if (effShape === "sign-route" || effShape === "sign-interstate") {
    return {
      width: Math.round(Math.max(width * 2.15 + 62, isRoot ? 206 : 170)),
      height: Math.round(Math.max(height * 2.2 + 54, isRoot ? 152 : 122))
    };
  }
  if (effShape === "sign-post-right" || effShape === "sign-banner" || effShape === "sign-crossroad") {
    return {
      width: Math.round(Math.max(width * 1.38 + 44, isRoot ? 178 : 140)),
      height: Math.round(Math.max(height * 2.0 + 42, isRoot ? 122 : 96))
    };
  }
  if (effShape === "sign-post-left") {
    width += 30;
    height += 10;
  }
  if (effShape === "star") {
    // Classic 5-point pentagram star (innerR = 0.381966 * outerR) with text centered
    // slightly above center (paddingBottom = 10% of height -> y_c = -0.10 * outerR).
    // Along the lower side-arm edge, half-width at bottom of content box (w, h) is:
    //   x = 0.6634 * outerR - 0.6882 * h  =>  d >= 1.507 * w + 2.075 * h
    const innerW = Math.max(28, width - (isRoot ? 14 : 10));
    const innerH = Math.max(18, height - (isRoot ? 12 : 8));
    const d = Math.round(
      Math.max(
        innerW * 1.52 + innerH * 2.1,
        height * 2.4,
        isRoot ? 144 : 100
      )
    );
    return { width: d, height: d };
  }
  if (effShape === "diamond") {
    width = Math.round(Math.max(width * 1.42 + 24, 110));
    height = Math.round(Math.max(height * 1.55 + 22, 68));
  }
  if (effShape === "honeycomb") {
    const d = Math.round(Math.max(width + 26, height + 30, isRoot ? 120 : 88));
    return { width: d, height: d };
  }
  if (effShape === "cloud") {
    width = Math.round(Math.max(width + 42, isRoot ? 144 : 118));
    height = Math.round(
      Math.max(height * 1.7 + 16, Math.min(width * 0.52, 112), isRoot ? 78 : 66)
    );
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
  isRoot = false,
  keepVisibleIds?: ReadonlySet<string>
): boolean {
  if (isRoot) return false;
  if (keepVisibleIds?.has(node.id)) return false;
  if (node.isTask && node.taskChecked) {
    return true;
  }
  if (node.children.length === 0) return false;
  return node.children.every((child) =>
    isNodeHiddenByCompletedFilter(child, false, keepVisibleIds)
  );
}

export function getVisibleChildren(
  node: MindNode,
  hideCompletedTasks: boolean,
  keepVisibleIds?: ReadonlySet<string>
): MindNode[] {
  if (!hideCompletedTasks) return node.children;
  return node.children.filter(
    (child) => !isNodeHiddenByCompletedFilter(child, false, keepVisibleIds)
  );
}

export function countDescendants(
  node: MindNode,
  hideCompletedTasks = false,
  keepVisibleIds?: ReadonlySet<string>
): number {
  let count = 0;
  for (const child of getVisibleChildren(node, hideCompletedTasks, keepVisibleIds)) {
    count += 1 + countDescendants(child, hideCompletedTasks, keepVisibleIds);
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
  showBranchCounts = true,
  lockedRootY?: ReadonlyMap<string, number>,
  keepVisibleCompletedIds?: ReadonlySet<string>
): { boxes: LayoutNodeBox[]; boxMap: Map<string, LayoutNodeBox> } {
  const boxes: LayoutNodeBox[] = [];
  const boxMap = new Map<string, LayoutNodeBox>();
  const fontFamily = resolveMapFontStack(doc.fontFamily) ?? getInterfaceFontFamily();
  const maxDepth = doc.maxDepth && doc.maxDepth > 0 ? doc.maxDepth : 0;

  let cursorY = 0;
  let hasAutoRoot = false;
  const placedRootBounds: Array<{ minX: number; maxX: number; minY: number; maxY: number }> = [];

  for (let rIdx = 0; rIdx < doc.roots.length; rIdx++) {
    const root = doc.roots[rIdx];
    const rootHideCompleted =
      typeof root.hideCompletedTasks === "boolean"
        ? root.hideCompletedTasks
        : hideCompletedTasks;
    const sizeCache = new Map<string, { width: number; height: number }>();
    const hiddenCache = new Map<string, boolean>();
    const visibleChildrenCache = new Map<string, MindNode[]>();
    const descCountCache = new Map<string, number>();

    const isHidden = (n: MindNode): boolean => {
      if (!rootHideCompleted) return false;
      if (keepVisibleCompletedIds?.has(n.id)) return false;
      const cached = hiddenCache.get(n.id);
      if (cached !== undefined) return cached;
      let hidden = false;
      if (n.isTask && n.taskChecked) {
        hidden = true;
      } else if (n.children.length > 0) {
        hidden = n.children.every((child) => isHidden(child));
      }
      hiddenCache.set(n.id, hidden);
      return hidden;
    };

    const getChildren = (n: MindNode): MindNode[] => {
      let kids = visibleChildrenCache.get(n.id);
      if (!kids) {
        kids = n.children.filter((child) => !child.hidden && !isHidden(child));
        visibleChildrenCache.set(n.id, kids);
      }
      return kids;
    };

    const countAllNonCompleted = (n: MindNode): number => {
      let count = 0;
      for (const child of n.children) {
        if (isHidden(child)) continue;
        count += 1 + countAllNonCompleted(child);
      }
      return count;
    };

    const countSelectivelyHidden = (n: MindNode): number => {
      let count = 0;
      for (const child of n.children) {
        if (isHidden(child)) continue;
        if (child.hidden) {
          count += 1 + countAllNonCompleted(child);
        }
      }
      return count;
    };

    const countVisible = (n: MindNode): number => {
      const cached = descCountCache.get(n.id);
      if (cached !== undefined) return cached;
      const count = countAllNonCompleted(n);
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
      markSubtree(root, false);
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
          showBranchCounts &&
          !node.style.hideCountBadge &&
          ((isFolded(node, depth) && countAllNonCompleted(node) > 0) ||
            countSelectivelyHidden(node) > 0);
        const badgeExtra = hasCountBadge && depth > 0 ? 24 : 0;
        s = measureNodeSize(node, depth, fontFamily, badgeExtra, doc.layout === "line");
        sizeCache.set(node.id, s);
      }
      return s;
    };

    const lockedY = lockedRootY?.get(root.id);
    const originX = root.rootPosition ? root.rootPosition.x : 0;
    const originY = root.rootPosition
      ? root.rootPosition.y
      : lockedY !== undefined
        ? lockedY
        : cursorY;

    const rootBoxes: LayoutNodeBox[] = [];

    if (doc.layout === "vertical") {
      layoutVerticalTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes, VERTICAL_H_GAP, VERTICAL_V_GAP);
    } else if (doc.layout === "orgchart") {
      layoutVerticalTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes, 32, 66);
    } else if (doc.layout === "flowchart") {
      layoutVerticalTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes, 40, 80);
    } else if (doc.layout === "radial") {
      layoutRadialTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else if (doc.layout === "timeline") {
      layoutTimelineTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else if (doc.layout === "fishbone") {
      layoutFishboneTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else if (doc.layout === "columns") {
      layoutColumnsTree(root, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes);
    } else {
      const hGap = doc.layout === "logic" ? 68 : H_GAP;
      layoutHorizontalTree(root, doc.layout, originX, originY, theme, getSize, isFolded, getChildren, countVisible, rootBoxes, hGap);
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

    let rootMinX = Infinity;
    let rootMaxX = -Infinity;
    let rootMinY = Infinity;
    let rootMaxY = -Infinity;
    for (const box of rootBoxes) {
      if (box.hiddenCount === 0) {
        box.hiddenCount = countSelectivelyHidden(box.node);
      }
      const off = offsetById.get(box.node.id);
      if (off) {
        box.x += off.dx;
        box.y += off.dy;
      }
      rootMinX = Math.min(rootMinX, box.x - box.width / 2);
      rootMaxX = Math.max(rootMaxX, box.x + box.width / 2);
      rootMinY = Math.min(rootMinY, box.y - box.height / 2);
      rootMaxY = Math.max(rootMaxY, box.y + box.height / 2);
    }

    // Prevent auto-stacked roots from overlapping any previously placed root's bounding box
    if (!root.rootPosition && lockedY === undefined && Number.isFinite(rootMinY)) {
      let requiredMinY = hasAutoRoot ? cursorY : -Infinity;
      for (const prev of placedRootBounds) {
        const horizOverlap = prev.minX <= rootMaxX + 24 && prev.maxX >= rootMinX - 24;
        if (horizOverlap) {
          requiredMinY = Math.max(requiredMinY, prev.maxY + MULTI_ROOT_GAP);
        }
      }
      if (Number.isFinite(requiredMinY) && rootMinY < requiredMinY) {
        const shiftY = requiredMinY - rootMinY;
        for (const box of rootBoxes) {
          box.y += shiftY;
        }
        rootMinY += shiftY;
        rootMaxY += shiftY;
      }
    }

    for (const box of rootBoxes) {
      boxes.push(box);
      boxMap.set(box.node.id, box);
    }

    if (Number.isFinite(rootMinY) && Number.isFinite(rootMaxY)) {
      placedRootBounds.push({ minX: rootMinX, maxX: rootMaxX, minY: rootMinY, maxY: rootMaxY });
    }

    if (!root.rootPosition) {
      hasAutoRoot = true;
      cursorY = Math.max(cursorY, (Number.isFinite(rootMaxY) ? rootMaxY : originY) + MULTI_ROOT_GAP);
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
  out: LayoutNodeBox[],
  hGap = H_GAP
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
    let side: "left" | "right";
    if (mode === "right" || mode === "logic") {
      side = "right";
    } else if (mode === "left") {
      side = "left";
    } else {
      // Balanced MindNode mindmap layout: respect explicit side, otherwise alternate right/left
      side = child.side ?? (idx % 2 === 0 ? "right" : "left");
    }

    if (side === "right") {
      rightChildren.push({ node: child, color: "" });
    } else {
      leftChildren.push({ node: child, color: "" });
    }
  });

  // Assign theme palette clockwise starting from upper-left around the root
  const clockwiseOrder: Array<{ node: MindNode; color: string }> = [];
  if (leftChildren.length > 0 && rightChildren.length > 0) {
    clockwiseOrder.push(leftChildren[0]);
    for (const item of rightChildren) clockwiseOrder.push(item);
    for (let i = leftChildren.length - 1; i >= 1; i--) clockwiseOrder.push(leftChildren[i]);
  } else {
    for (const item of rightChildren) clockwiseOrder.push(item);
    for (const item of leftChildren) clockwiseOrder.push(item);
  }
  const paletteLen = theme.branchPalette.length;
  clockwiseOrder.forEach((entry, cIdx) => {
    let pIdx = cIdx % paletteLen;
    // On a closed clockwise loop, prevent the final branch from matching index 0 right beside it
    if (
      leftChildren.length > 0 &&
      rightChildren.length > 0 &&
      clockwiseOrder.length > paletteLen &&
      cIdx === clockwiseOrder.length - 1 &&
      pIdx === 0 &&
      paletteLen > 2
    ) {
      pIdx = 1;
    }
    const paletteColor = theme.branchPalette[pIdx];
    entry.color = entry.node.style.branchColor || paletteColor;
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
        ? parentEdgeX + hGap + s.width / 2
        : parentEdgeX - hGap - s.width / 2;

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
  out: LayoutNodeBox[],
  hGap = VERTICAL_H_GAP,
  vGap = VERTICAL_V_GAP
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
      if (i > 0) total += hGap;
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
    const totalW = widths.reduce((a, b) => a + b, 0) + hGap * (kids.length - 1);
    let curX = centerX - totalW / 2;
    const nextTopY = y + s.height / 2 + vGap;

    for (let i = 0; i < kids.length; i++) {
      const w = widths[i];
      const childColor =
        depth === 0
          ? kids[i].style.branchColor || theme.branchPalette[i % theme.branchPalette.length]
          : color;
      place(kids[i], node.id, depth + 1, curX + w / 2, nextTopY, childColor);
      curX += w + hGap;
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

function layoutFishboneTree(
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
  const categories = getChildren(root);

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

  if (rootFolded || categories.length === 0) return;

  interface FlatSub {
    node: MindNode;
    parentId: string;
    depth: number;
    width: number;
    height: number;
    color: string;
    hiddenCount: number;
  }

  const RIB_SLOPE = 0.42;
  const SUB_ROW_GAP = 14;
  const SUB_INDENT = 22;
  const RIB_PAD_Y = 36;
  const RIB_BASE_OFFSET = 110;

  let topRightBound = originX - rootSize.width / 2 - 54;
  let bottomRightBound = originX - rootSize.width / 2 - 96;

  categories.forEach((cat, idx) => {
    const dir: -1 | 1 = idx % 2 === 0 ? -1 : 1;
    const catSize = getSize(cat, 1);
    const catColor = cat.style.branchColor || theme.branchPalette[idx % theme.branchPalette.length];
    const catFolded = isFolded(cat, 1);

    const flatSubs: FlatSub[] = [];
    const collectSubs = (parent: MindNode, depth: number, inheritedColor: string) => {
      if (isFolded(parent, depth - 1)) return;
      for (const child of getChildren(parent)) {
        const s = getSize(child, depth);
        const col = child.style.branchColor || inheritedColor;
        const folded = isFolded(child, depth);
        flatSubs.push({
          node: child,
          parentId: parent.id,
          depth,
          width: s.width,
          height: s.height,
          color: col,
          hiddenCount: folded ? countVisible(child) : 0
        });
        if (!folded) {
          collectSubs(child, depth + 1, col);
        }
      }
    };
    if (!catFolded) {
      collectSubs(cat, 2, catColor);
    }

    const totalSubH =
      flatSubs.length > 0
        ? flatSubs.reduce((acc, s) => acc + s.height, 0) + SUB_ROW_GAP * (flatSubs.length - 1)
        : 0;
    const ribHeight = Math.max(RIB_BASE_OFFSET, totalSubH + RIB_PAD_Y * 2 + catSize.height / 2);

    let maxLeftExtent = catSize.width / 2 + ribHeight * RIB_SLOPE;
    let curRowDist = RIB_PAD_Y;
    for (const sub of flatSubs) {
      const distFromSpine = curRowDist + sub.height / 2;
      const ribXOffset = distFromSpine * RIB_SLOPE;
      const subLeftExtent = ribXOffset + 32 + (sub.depth - 2) * SUB_INDENT + sub.width;
      if (subLeftExtent > maxLeftExtent) maxLeftExtent = subLeftExtent;
      curRowDist += sub.height + SUB_ROW_GAP;
    }

    const rightBound = dir === -1 ? topRightBound : bottomRightBound;
    const catRightExtent = Math.max(0, catSize.width / 2 - ribHeight * RIB_SLOPE);
    const anchorX = rightBound - catRightExtent;

    const catCenterX = anchorX - ribHeight * RIB_SLOPE;
    const catCenterY = originY + dir * ribHeight;

    out.push({
      node: cat,
      parentId: root.id,
      rootId: root.id,
      depth: 1,
      x: catCenterX,
      y: catCenterY,
      width: catSize.width,
      height: catSize.height,
      color: catColor,
      side: dir === -1 ? "right" : "left",
      hiddenCount: catFolded ? countVisible(cat) : 0
    });

    let subCursor = RIB_PAD_Y;
    for (const sub of flatSubs) {
      const distFromSpine = subCursor + sub.height / 2;
      const ribXAtY = anchorX - distFromSpine * RIB_SLOPE;
      const subRightEdge = ribXAtY - 30 - (sub.depth - 2) * SUB_INDENT;
      out.push({
        node: sub.node,
        parentId: sub.parentId,
        rootId: root.id,
        depth: sub.depth,
        x: subRightEdge - sub.width / 2,
        y: originY + dir * distFromSpine,
        width: sub.width,
        height: sub.height,
        color: sub.color,
        side: "left",
        hiddenCount: sub.hiddenCount
      });
      subCursor += sub.height + SUB_ROW_GAP;
    }

    const nextRightBound = anchorX - maxLeftExtent - 44;
    if (dir === -1) {
      topRightBound = nextRightBound;
    } else {
      bottomRightBound = nextRightBound;
    }
  });
}

function layoutColumnsTree(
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
  const cols = getChildren(root);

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

  if (rootFolded || cols.length === 0) return;

  interface FlatColItem {
    node: MindNode;
    parentId: string;
    depth: number;
    width: number;
    height: number;
    color: string;
    hiddenCount: number;
  }

  const COL_GAP = 36;
  const ROW_GAP = 14;
  const INDENT_STEP = 22;

  const colData = cols.map((colNode, idx) => {
    const headerSize = getSize(colNode, 1);
    const colColor = colNode.style.branchColor || theme.branchPalette[idx % theme.branchPalette.length];
    const headerFolded = isFolded(colNode, 1);
    const items: FlatColItem[] = [];

    const walkCol = (parent: MindNode, depth: number, inheritedColor: string) => {
      for (const child of getChildren(parent)) {
        const s = getSize(child, depth);
        const c = child.style.branchColor || inheritedColor;
        const f = isFolded(child, depth);
        items.push({
          node: child,
          parentId: parent.id,
          depth,
          width: s.width,
          height: s.height,
          color: c,
          hiddenCount: f ? countVisible(child) : 0
        });
        if (!f) walkCol(child, depth + 1, c);
      }
    };

    if (!headerFolded) {
      walkCol(colNode, 2, colColor);
    }

    let maxW = Math.max(headerSize.width + (colNode.style.halo ? 20 : 0), 140);
    for (const item of items) {
      const reqW = (item.depth - 2) * INDENT_STEP + 18 + item.width;
      if (reqW > maxW) maxW = reqW;
    }

    return { colNode, headerSize, colColor, headerFolded, items, colWidth: maxW };
  });

  const totalW =
    colData.reduce((acc, c) => acc + c.colWidth, 0) + COL_GAP * (colData.length - 1);
  const maxHeaderH = colData.reduce((m, c) => Math.max(m, c.headerSize.height), 0);
  const headerCenterY = originY + rootSize.height / 2 + 62 + maxHeaderH / 2;

  let curLeftX = originX - totalW / 2;
  for (const col of colData) {
    const colCenterX = curLeftX + col.colWidth / 2;
    out.push({
      node: col.colNode,
      parentId: root.id,
      rootId: root.id,
      depth: 1,
      x: colCenterX,
      y: headerCenterY,
      width: col.headerSize.width,
      height: col.headerSize.height,
      color: col.colColor,
      side: "center",
      hiddenCount: col.headerFolded ? countVisible(col.colNode) : 0
    });

    let curY = headerCenterY + col.headerSize.height / 2 + 26;
    for (const item of col.items) {
      const leftEdge = curLeftX + 18 + (item.depth - 2) * INDENT_STEP;
      out.push({
        node: item.node,
        parentId: item.parentId,
        rootId: root.id,
        depth: item.depth,
        x: leftEdge + item.width / 2,
        y: curY + item.height / 2,
        width: item.width,
        height: item.height,
        color: item.color,
        side: "right",
        hiddenCount: item.hiddenCount
      });
      curY += item.height + ROW_GAP;
    }

    curLeftX += col.colWidth + COL_GAP;
  }
}

import {
  BranchLineStyle,
  LayoutMode,
  MindMapDocument,
  MindNode,
  NodeVisualMeta,
  PureNodeSettings,
  SerializedVisualData,
  ThemeId
} from "./types";

const LEGACY_META_BLOCK_REGEX = /\n*%%\s*pure-node-data\s*\n([\s\S]*?)\n%%\s*$/;
const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const YAML_META_LINE_REGEX = /^pure-node-data\s*:\s*(.*)$/m;

let idCounter = 1;
export function createNodeId(): string {
  return `pn_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

function slugify(text: string): string {
  return (
    text
      .replace(/\*\*|__|~~|`/g, "")
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, "$2$1")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "node"
  );
}

/**
 * Assigns deterministic hierarchical metaKeys across a tree so visual metadata
 * (shapes, manual offsets, colors, connections) survives external Markdown edits.
 */
export function assignMetaKeys(roots: MindNode[]): void {
  const usedKeys = new Set<string>();

  const walk = (node: MindNode, parentKey: string) => {
    const baseSlug = slugify(node.text);
    const prefix = parentKey ? `${parentKey}/${baseSlug}` : baseSlug;
    let candidate = prefix;
    let suffix = 2;
    while (usedKeys.has(candidate)) {
      candidate = `${prefix}~${suffix++}`;
    }
    usedKeys.add(candidate);
    node.metaKey = candidate;
    for (const child of node.children) {
      walk(child, candidate);
    }
  };

  for (const root of roots) {
    walk(root, "");
  }
}

function parseYamlStringScalar(rawVal: string): string {
  const trimmed = rawVal.trim();
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function formatYamlSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function extractVisualDataFromFrontmatter(frontmatterBlock: string): {
  cleanedFrontmatter: string;
  visualData: SerializedVisualData | null;
} {
  const match = frontmatterBlock.match(FRONTMATTER_REGEX);
  if (!match) {
    return { cleanedFrontmatter: frontmatterBlock, visualData: null };
  }

  const inner = match[1];
  const lineMatch = inner.match(YAML_META_LINE_REGEX);
  if (!lineMatch) {
    return { cleanedFrontmatter: frontmatterBlock, visualData: null };
  }

  let parsed: SerializedVisualData | null = null;
  try {
    const jsonStr = parseYamlStringScalar(lineMatch[1]);
    const obj = JSON.parse(jsonStr) as SerializedVisualData;
    if (obj && typeof obj === "object") {
      parsed = obj;
    }
  } catch {
    parsed = null;
  }

  return { cleanedFrontmatter: frontmatterBlock, visualData: parsed };
}

function upsertYamlVisualData(frontmatterBlock: string, jsonString: string): string {
  const yamlLine = `pure-node-data: ${formatYamlSingleQuoted(jsonString)}`;

  if (!frontmatterBlock.trim()) {
    return `---\n${yamlLine}\n---`;
  }

  const match = frontmatterBlock.match(FRONTMATTER_REGEX);
  if (!match) {
    return `---\n${yamlLine}\n---`;
  }

  const inner = match[1];
  if (YAML_META_LINE_REGEX.test(inner)) {
    const updatedInner = inner.replace(YAML_META_LINE_REGEX, yamlLine);
    return `---\n${updatedInner}\n---`;
  }

  const trimmedInner = inner.trimEnd();
  return `---\n${trimmedInner}\n${yamlLine}\n---`;
}

export function parseMarkdownToDocument(
  rawContent: string,
  fallbackTitle: string,
  settings: PureNodeSettings
): MindMapDocument {
  let content = rawContent.replace(/\r\n/g, "\n");
  let visualData: SerializedVisualData = { version: 1 };

  // 1. Extract YAML frontmatter verbatim & read pure-node-data if stored there
  let frontmatter = "";
  const fmMatch = content.match(FRONTMATTER_REGEX);
  if (fmMatch) {
    frontmatter = fmMatch[0].trimEnd();
    content = content.slice(fmMatch[0].length);
    const extracted = extractVisualDataFromFrontmatter(frontmatter);
    if (extracted.visualData) {
      visualData = extracted.visualData;
    }
  }

  // 2. Fallback: migrate legacy %% pure-node-data %% block if present at bottom of body
  const legacyMatch = content.match(LEGACY_META_BLOCK_REGEX);
  if (legacyMatch) {
    if (!visualData.nodes && !visualData.layout) {
      try {
        const parsed = JSON.parse(legacyMatch[1].trim()) as SerializedVisualData;
        if (parsed && typeof parsed === "object") {
          visualData = parsed;
        }
      } catch {
        // Ignore malformed legacy block
      }
    }
    content = content.slice(0, legacyMatch.index).trimEnd();
  }

  // 3. Parse headings, bullets, tasks, and paragraph notes into a clean tree
  const lines = content.split("\n");
  const roots: MindNode[] = [];

  const headingStack: Array<{ level: number; node: MindNode }> = [];
  let listStack: Array<{ indent: number; node: MindNode }> = [];
  let lastNode: MindNode | null = null;

  const ensureFallbackRoot = (): MindNode => {
    if (roots.length === 0) {
      const rootNode: MindNode = {
        id: createNodeId(),
        metaKey: "",
        text: fallbackTitle || "Central Topic",
        origin: "heading",
        headingLevel: 1,
        style: {},
        children: []
      };
      roots.push(rootNode);
      headingStack.push({ level: 1, node: rootNode });
      return rootNode;
    }
    return roots[roots.length - 1];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const node: MindNode = {
        id: createNodeId(),
        metaKey: "",
        text,
        origin: "heading",
        headingLevel: level,
        style: {},
        children: []
      };

      listStack = [];

      while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
        headingStack.pop();
      }

      if (headingStack.length === 0) {
        roots.push(node);
      } else {
        headingStack[headingStack.length - 1].node.children.push(node);
      }
      headingStack.push({ level, node });
      lastNode = node;
      continue;
    }

    const listMatch = line.match(/^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/);
    if (listMatch) {
      const indent = listMatch[1].replace(/\t/g, "  ").length;
      const isOrdered = Boolean(listMatch[3]);
      let text = listMatch[4].trim();
      let isTask = false;
      let taskChecked = false;

      const taskMatch = text.match(/^\[([ xX])\]\s+(.*)$/);
      if (taskMatch) {
        isTask = true;
        taskChecked = taskMatch[1].toLowerCase() === "x";
        text = taskMatch[2].trim();
      }

      const node: MindNode = {
        id: createNodeId(),
        metaKey: "",
        text,
        origin: "list",
        isTask: isTask || undefined,
        taskChecked: isTask ? taskChecked : undefined,
        listStyle: !isTask && isOrdered ? "ordered" : undefined,
        style: {},
        children: []
      };

      while (listStack.length > 0 && listStack[listStack.length - 1].indent >= indent) {
        listStack.pop();
      }

      if (listStack.length > 0) {
        listStack[listStack.length - 1].node.children.push(node);
      } else if (headingStack.length > 0) {
        headingStack[headingStack.length - 1].node.children.push(node);
      } else {
        const root = ensureFallbackRoot();
        root.children.push(node);
      }

      listStack.push({ indent, node });
      lastNode = node;
      continue;
    }

    const target = lastNode ?? ensureFallbackRoot();
    target.note = target.note ? `${target.note}\n${trimmed}` : trimmed;
  }

  if (roots.length === 0) {
    ensureFallbackRoot();
  }

  // 4. Compute deterministic metaKeys and rehydrate visual metadata
  assignMetaKeys(roots);
  const metaMap = visualData.nodes ?? {};

  const applyMeta = (node: MindNode) => {
    const meta = metaMap[node.metaKey];
    if (meta) {
      const styleTarget = node.style;
      if (meta.shape) styleTarget.shape = meta.shape;
      if (meta.branchColor) styleTarget.branchColor = meta.branchColor;
      if (meta.fillMode) styleTarget.fillMode = meta.fillMode;
      if (meta.fillColor) styleTarget.fillColor = meta.fillColor;
      if (meta.borderColor) styleTarget.borderColor = meta.borderColor;
      if (
        meta.borderWeight === "thin" ||
        meta.borderWeight === "normal" ||
        meta.borderWeight === "bold"
      ) {
        styleTarget.borderWeight = meta.borderWeight;
      }
      if (meta.hideBorder) styleTarget.hideBorder = true;
      if (meta.hideTaskIndicator) styleTarget.hideTaskIndicator = true;
      if (meta.hideCountBadge) styleTarget.hideCountBadge = true;
      if (meta.halo) styleTarget.halo = true;
      if (meta.textColor) styleTarget.textColor = meta.textColor;
      if (meta.lineStyle) styleTarget.lineStyle = meta.lineStyle;
      if (meta.customWidth) styleTarget.customWidth = meta.customWidth;
      if (meta.customHeight) styleTarget.customHeight = meta.customHeight;
      if (
        meta.sticker &&
        (meta.sticker.type === "lucide" || meta.sticker.type === "emoji") &&
        typeof meta.sticker.value === "string" &&
        meta.sticker.value.trim().length > 0
      ) {
        styleTarget.sticker = {
          type: meta.sticker.type,
          value: meta.sticker.value.trim(),
          ...(typeof meta.sticker.size === "number" ? { size: meta.sticker.size } : {}),
          ...(typeof meta.sticker.color === "string" && meta.sticker.color.trim()
            ? { color: meta.sticker.color.trim() }
            : {}),
          ...(meta.sticker.position === "above" ||
          meta.sticker.position === "left" ||
          meta.sticker.position === "right" ||
          meta.sticker.position === "below"
            ? { position: meta.sticker.position }
            : {}),
          ...(meta.sticker.hideText ? { hideText: true } : {})
        };
      }
      if (meta.collapsed !== undefined) node.collapsed = meta.collapsed;
      if (meta.hidden) node.hidden = true;
      if (typeof meta.hideCompletedTasks === "boolean") {
        node.hideCompletedTasks = meta.hideCompletedTasks;
      }
      if (meta.side) node.side = meta.side;
      if (meta.manualOffset) node.manualOffset = { ...meta.manualOffset };
      if (meta.rootPosition) node.rootPosition = { ...meta.rootPosition };
      if (meta.visualTags && meta.visualTags.length > 0) {
        node.visualTags = [...meta.visualTags];
      }
      if (meta.edgeLabel) {
        node.edgeLabel = meta.edgeLabel;
      }
    }
    for (const child of node.children) {
      applyMeta(child);
    }
  };

  for (const root of roots) {
    applyMeta(root);
  }

  return {
    frontmatter,
    roots,
    layout:
      (visualData.layout as string) === "brace"
        ? "line"
        : (visualData.layout as LayoutMode) ?? settings.defaultLayout,
    theme: (visualData.theme as ThemeId) ?? settings.defaultTheme,
    defaultLineStyle: (visualData.defaultLineStyle as BranchLineStyle) ?? settings.defaultLineStyle,
    backgroundColor: visualData.backgroundColor,
    outlineColor:
      typeof visualData.outlineColor === "string" && visualData.outlineColor.trim()
        ? visualData.outlineColor.trim()
        : undefined,
    colorScheme:
      visualData.colorScheme === "light" || visualData.colorScheme === "dark"
        ? visualData.colorScheme
        : undefined,
    flatStyle: Boolean(visualData.flatStyle) || undefined,
    shadowLevel:
      visualData.shadowLevel === "off" ||
      visualData.shadowLevel === "soft" ||
      visualData.shadowLevel === "raised"
        ? visualData.shadowLevel
        : visualData.flatStyle
          ? "off"
          : settings.defaultShadow || "soft",
    borderWeight:
      visualData.borderWeight === "thin" ||
      visualData.borderWeight === "normal" ||
      visualData.borderWeight === "bold"
        ? visualData.borderWeight
        : settings.defaultBorderWeight || "normal",
    fontFamily:
      visualData.fontFamily === "default" ||
      visualData.fontFamily === "rounded" ||
      visualData.fontFamily === "serif" ||
      visualData.fontFamily === "geometric" ||
      visualData.fontFamily === "chalk" ||
      visualData.fontFamily === "mono"
        ? visualData.fontFamily
        : settings.defaultFont || "default",
    showBackgroundDots:
      typeof visualData.showBackgroundDots === "boolean"
        ? visualData.showBackgroundDots
        : undefined,
    showBranchCounts:
      typeof visualData.showBranchCounts === "boolean"
        ? visualData.showBranchCounts
        : undefined,
    showOutlineGuides:
      typeof visualData.showOutlineGuides === "boolean"
        ? visualData.showOutlineGuides
        : undefined,
    hideCompletedTasks:
      typeof visualData.hideCompletedTasks === "boolean"
        ? visualData.hideCompletedTasks
        : undefined,
    maxDepth:
      typeof visualData.maxDepth === "number" && visualData.maxDepth > 0
        ? Math.floor(visualData.maxDepth)
        : undefined,
    connections: Array.isArray(visualData.connections) ? visualData.connections : []
  };
}

export function serializeDocumentToMarkdown(doc: MindMapDocument): string {
  assignMetaKeys(doc.roots);

  const bodyLines: string[] = [];

  const writeChildren = (children: MindNode[], childDepth: number, parentIsList: boolean) => {
    let orderedIdx = 0;
    for (const child of children) {
      const childIsList = child.origin === "list" || Boolean(child.isTask);
      const isOrd = childIsList && !child.isTask && child.listStyle === "ordered";
      if (isOrd) {
        orderedIdx += 1;
      } else {
        orderedIdx = 0;
      }
      writeNode(
        child,
        childDepth,
        parentIsList ? childDepth : childIsList ? 1 : 0,
        isOrd ? orderedIdx : undefined
      );
    }
  };

  const writeNode = (node: MindNode, depth: number, listDepth: number, orderNum?: number) => {
    const useHeading =
      depth === 0 || (node.origin === "heading" && !node.isTask && listDepth === 0 && depth <= 5);

    if (useHeading) {
      const level = Math.min(6, Math.max(1, node.headingLevel ?? depth + 1));
      if (bodyLines.length > 0 && bodyLines[bodyLines.length - 1] !== "") {
        bodyLines.push("");
      }
      bodyLines.push(`${"#".repeat(level)} ${node.text}`);
      if (node.note && node.note.trim()) {
        bodyLines.push("");
        bodyLines.push(node.note.trim());
      }
      if (
        node.children.length > 0 &&
        (node.children[0].origin === "list" || Boolean(node.children[0].isTask))
      ) {
        bodyLines.push("");
      }
      writeChildren(node.children, depth + 1, false);
    } else {
      const indent = "  ".repeat(Math.max(0, listDepth - 1));
      const prefix = node.isTask
        ? node.taskChecked
          ? "- [x] "
          : "- [ ] "
        : node.listStyle === "ordered"
          ? `${orderNum ?? 1}. `
          : "- ";
      bodyLines.push(`${indent}${prefix}${node.text}`);
      if (node.note && node.note.trim()) {
        const noteIndent = "  ".repeat(Math.max(0, listDepth));
        for (const noteLine of node.note.trim().split("\n")) {
          bodyLines.push(`${noteIndent}${noteLine}`);
        }
      }
      let orderedIdx = 0;
      for (const child of node.children) {
        const isOrd = !child.isTask && child.listStyle === "ordered";
        orderedIdx = isOrd ? orderedIdx + 1 : 0;
        writeNode(child, depth + 1, listDepth + 1, isOrd ? orderedIdx : undefined);
      }
    }
  };

  for (let i = 0; i < doc.roots.length; i++) {
    const root = doc.roots[i];
    root.origin = "heading";
    root.headingLevel = 1;
    root.isTask = undefined;
    root.taskChecked = undefined;
    writeNode(root, 0, 0);
  }

  // Collect only non-empty visual metadata so the YAML property stays compact
  const nodesMeta: Record<string, NodeVisualMeta> = {};
  const collectMeta = (node: MindNode) => {
    const meta: NodeVisualMeta = {};
    if (node.style.shape) meta.shape = node.style.shape;
    if (node.style.branchColor) meta.branchColor = node.style.branchColor;
    if (node.style.fillMode) meta.fillMode = node.style.fillMode;
    if (node.style.fillColor) meta.fillColor = node.style.fillColor;
    if (node.style.borderColor) meta.borderColor = node.style.borderColor;
    if (node.style.borderWeight) meta.borderWeight = node.style.borderWeight;
    if (node.style.hideBorder) meta.hideBorder = true;
    if (node.style.hideTaskIndicator) meta.hideTaskIndicator = true;
    if (node.style.hideCountBadge) meta.hideCountBadge = true;
    if (node.style.halo) meta.halo = true;
    if (node.style.textColor) meta.textColor = node.style.textColor;
    if (node.style.lineStyle) meta.lineStyle = node.style.lineStyle;
    if (node.style.customWidth) meta.customWidth = node.style.customWidth;
    if (node.style.customHeight) meta.customHeight = node.style.customHeight;
    if (node.style.sticker && node.style.sticker.value.trim().length > 0) {
      const st = node.style.sticker;
      meta.sticker = {
        type: st.type,
        value: st.value.trim(),
        ...(st.size ? { size: Math.round(st.size) } : {}),
        ...(st.color ? { color: st.color } : {}),
        ...(st.position && st.position !== "above" ? { position: st.position } : {}),
        ...(st.hideText ? { hideText: true } : {})
      };
    }
    if (node.collapsed) meta.collapsed = true;
    if (node.hidden) meta.hidden = true;
    if (typeof node.hideCompletedTasks === "boolean") {
      meta.hideCompletedTasks = node.hideCompletedTasks;
    }
    if (node.side) meta.side = node.side;
    if (
      node.manualOffset &&
      (Math.abs(node.manualOffset.dx) > 0.5 || Math.abs(node.manualOffset.dy) > 0.5)
    ) {
      meta.manualOffset = {
        dx: Math.round(node.manualOffset.dx),
        dy: Math.round(node.manualOffset.dy)
      };
    }
    if (node.rootPosition) {
      meta.rootPosition = {
        x: Math.round(node.rootPosition.x),
        y: Math.round(node.rootPosition.y)
      };
    }
    if (node.visualTags && node.visualTags.length > 0) {
      meta.visualTags = node.visualTags;
    }
    if (node.edgeLabel && node.edgeLabel.trim()) {
      meta.edgeLabel = node.edgeLabel.trim();
    }

    if (Object.keys(meta).length > 0) {
      nodesMeta[node.metaKey] = meta;
    }
    for (const child of node.children) {
      collectMeta(child);
    }
  };

  for (const root of doc.roots) {
    collectMeta(root);
  }

  const visualPayload: SerializedVisualData = {
    version: 1,
    layout: doc.layout,
    theme: doc.theme,
    defaultLineStyle: doc.defaultLineStyle,
    ...(doc.backgroundColor ? { backgroundColor: doc.backgroundColor } : {}),
    ...(doc.outlineColor ? { outlineColor: doc.outlineColor } : {}),
    ...(doc.colorScheme && doc.colorScheme !== "auto" ? { colorScheme: doc.colorScheme } : {}),
    ...(doc.shadowLevel
      ? { shadowLevel: doc.shadowLevel }
      : doc.flatStyle
        ? { shadowLevel: "off" }
        : {}),
    ...(doc.borderWeight ? { borderWeight: doc.borderWeight } : {}),
    ...(doc.fontFamily ? { fontFamily: doc.fontFamily } : {}),
    ...(typeof doc.showBackgroundDots === "boolean"
      ? { showBackgroundDots: doc.showBackgroundDots }
      : {}),
    ...(typeof doc.showBranchCounts === "boolean"
      ? { showBranchCounts: doc.showBranchCounts }
      : {}),
    ...(typeof doc.showOutlineGuides === "boolean"
      ? { showOutlineGuides: doc.showOutlineGuides }
      : {}),
    ...(typeof doc.hideCompletedTasks === "boolean"
      ? { hideCompletedTasks: doc.hideCompletedTasks }
      : {}),
    ...(doc.maxDepth && doc.maxDepth > 0 ? { maxDepth: doc.maxDepth } : {})
  };
  if (Object.keys(nodesMeta).length > 0) {
    visualPayload.nodes = nodesMeta;
  }
  if (doc.connections.length > 0) {
    visualPayload.connections = doc.connections;
  }

  const updatedFrontmatter = upsertYamlVisualData(
    doc.frontmatter,
    JSON.stringify(visualPayload)
  );
  doc.frontmatter = updatedFrontmatter;

  const body = bodyLines.join("\n").trimEnd();
  return `${updatedFrontmatter}\n${body}\n`;
}

/**
 * Helper: ensure `pure-node: true` exists in YAML frontmatter (used when creating a new mind map
 * or converting a regular note / Pure Tasks note into a Pure Node mind map).
 */
export function ensurePureNodeFrontmatter(rawContent: string): string {
  const normalized = rawContent.replace(/\r\n/g, "\n");
  const fmMatch = normalized.match(FRONTMATTER_REGEX);
  if (fmMatch) {
    const fm = fmMatch[0];
    if (/^pure-node\s*:/m.test(fm)) {
      return normalized;
    }
    const inserted = fm.replace(/^---\n/, "---\npure-node: true\n");
    return inserted + normalized.slice(fm.length);
  }
  return `---\npure-node: true\n---\n${normalized}`;
}

/**
 * Normalizes a vault folder path by trimming whitespace and leading/trailing slashes.
 */
export function normalizeFolderPath(folderPath: string): string {
  return folderPath.trim().replace(/^\/+|\/+$/g, "");
}

/**
 * Checks whether a Markdown file resides inside the configured Mind Maps folder
 * (including any nested subfolders).
 */
export function isFileInMindMapsFolder(
  filePath: string,
  mindMapsFolder: string
): boolean {
  const folder = normalizeFolderPath(mindMapsFolder);
  if (!folder) return false;
  const normalizedFile = filePath.replace(/^\/+/, "");
  return normalizedFile.toLowerCase().startsWith(`${folder.toLowerCase()}/`);
}

/**
 * Checks whether a note should automatically open in Pure Node view based on
 * the configured Mind Maps folder or its YAML frontmatter.
 */
export function shouldAutoOpenAsPureNode(
  frontmatter: Record<string, unknown> | undefined,
  settings: PureNodeSettings,
  filePath?: string
): boolean {
  if (filePath && isFileInMindMapsFolder(filePath, settings.mindMapsFolder)) {
    return true;
  }
  if (settings.autoOpenPureNode && frontmatter) {
    const pn = frontmatter["pure-node"];
    if (pn === true || pn === "true") return true;
    const pnData = frontmatter["pure-node-data"];
    if (typeof pnData === "string" && pnData.trim().length > 0) return true;
  }
  return false;
}

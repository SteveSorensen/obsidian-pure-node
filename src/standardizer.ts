import { MindMapDocument, MindNode, PureNodeSettings } from "./types";
import { assignMetaKeys, isFileInMindMapsFolder } from "./parser";

export function shouldAutoStandardizeFile(
  filePath: string | undefined,
  settings: PureNodeSettings
): boolean {
  const hasRule = Boolean(
    settings.standardizeTitleCase || settings.standardizeHeadingsToBullets
  );
  if (!hasRule) return false;
  if (settings.autoStandardizeOnSave) return true;
  return Boolean(filePath && isFileInMindMapsFolder(filePath, settings.mindMapsFolder));
}

const SMALL_WORDS = new Set<string>([
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "if",
  "in",
  "is",
  "nor",
  "of",
  "off",
  "on",
  "or",
  "per",
  "so",
  "the",
  "to",
  "up",
  "via",
  "yet"
]);

const BUILTIN_ACRONYMS = new Set<string>([
  "AI",
  "ML",
  "API",
  "JSON",
  "XML",
  "HTML",
  "CSS",
  "JS",
  "TS",
  "URL",
  "HTTP",
  "HTTPS",
  "SQL",
  "PDF",
  "EPUB",
  "SVG",
  "PNG",
  "OLED",
  "USA",
  "UK",
  "EU",
  "US",
  "NASA",
  "FBI",
  "CIA",
  "NSA",
  "IRS",
  "DIY",
  "FYI",
  "FAQ",
  "TV",
  "RV",
  "EV",
  "401K"
]);

const BUILTIN_MIXED_CASE = new Map<string, string>([
  ["ipad", "iPad"],
  ["ipados", "iPadOS"],
  ["iphone", "iPhone"],
  ["ipod", "iPod"],
  ["itunes", "iTunes"],
  ["imac", "iMac"],
  ["imessage", "iMessage"],
  ["ios", "iOS"],
  ["macos", "macOS"],
  ["icloud", "iCloud"],
  ["github", "GitHub"],
  ["youtube", "YouTube"],
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"]
]);

// Matches protected Markdown/inline tokens that must never be case-modified
const PROTECTED_TOKEN_REGEX =
  /(\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\)|`[^`]+`|https?:\/\/\S+|(?:^|\s)#[a-zA-Z0-9/_-]+)/g;

interface PreservedLexicon {
  acronyms: Set<string>;
  mixedCase: Map<string, string>;
}

function buildPreservedLexicon(customWordsRaw: string): PreservedLexicon {
  const acronyms = new Set<string>(BUILTIN_ACRONYMS);
  const mixedCase = new Map<string, string>(BUILTIN_MIXED_CASE);

  const tokens = (customWordsRaw || "")
    .split(/[,\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    if (token === token.toUpperCase() && /[A-Z]/.test(token)) {
      acronyms.add(token);
    } else if (/[A-Z]/.test(token) && /[a-z]/.test(token)) {
      mixedCase.set(token.toLowerCase(), token);
    } else {
      acronyms.add(token.toUpperCase());
    }
  }

  return { acronyms, mixedCase };
}

function titleCaseSubWord(
  rawWord: string,
  isEdgeWord: boolean,
  lexicon: PreservedLexicon
): string {
  // Split leading/trailing punctuation (quotes, parens, bold/italic markers, etc.)
  const match = rawWord.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'’]+)([^A-Za-z0-9]*)$/);
  if (!match) return rawWord;

  const [, lead, core, trail] = match;
  const lower = core.toLowerCase();

  const mixed = lexicon.mixedCase.get(lower);
  if (mixed) {
    return `${lead}${mixed}${trail}`;
  }

  const upper = core.toUpperCase();
  if (core === upper && lexicon.acronyms.has(upper)) {
    return `${lead}${upper}${trail}`;
  }

  // Preserve intentional internal camelCase/mixed-case (e.g. PureNode, eBay)
  if (/[a-z]/.test(core) && /[A-Z]/.test(core.slice(1))) {
    return rawWord;
  }

  if (!isEdgeWord && SMALL_WORDS.has(lower)) {
    return `${lead}${lower}${trail}`;
  }

  // Capitalize first alphabetic character, lowercase the rest (preserving apostrophes like Don't / Don’t)
  const firstAlphaIdx = lower.search(/[a-z]/);
  if (firstAlphaIdx === -1) {
    return `${lead}${core}${trail}`;
  }
  const capitalized =
    lower.slice(0, firstAlphaIdx) +
    lower[firstAlphaIdx].toUpperCase() +
    lower.slice(firstAlphaIdx + 1);
  return `${lead}${capitalized}${trail}`;
}

function titleCaseSegment(
  segment: string,
  lexicon: PreservedLexicon,
  isFirstSegment: boolean,
  isLastSegment: boolean
): string {
  const parts = segment.split(/(\s+)/);
  // Identify indices of non-whitespace tokens
  const wordIndices: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] && !/^\s+$/.test(parts[i])) {
      wordIndices.push(i);
    }
  }
  if (wordIndices.length === 0) return segment;

  const firstWordIdx = wordIndices[0];
  const lastWordIdx = wordIndices[wordIndices.length - 1];

  let afterColon = false;
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i];
    if (!token || /^\s+$/.test(token)) continue;

    const isFirst = (isFirstSegment && i === firstWordIdx) || afterColon;
    const isLast = isLastSegment && i === lastWordIdx;

    if (token.includes("-") && !/^[-]+$/.test(token)) {
      const hyParts = token.split("-");
      parts[i] = hyParts
        .map((hp, idx) =>
          hp
            ? titleCaseSubWord(
                hp,
                (isFirst && idx === 0) || (isLast && idx === hyParts.length - 1),
                lexicon
              )
            : hp
        )
        .join("-");
    } else {
      parts[i] = titleCaseSubWord(token, isFirst || isLast, lexicon);
    }

    afterColon = /[:?!—–]$/.test(token);
  }

  return parts.join("");
}

/**
 * Markdown-safe Title Case conversion: preserves [[wikilinks]], [md](links),
 * `inline code`, URLs, #tags, brand casing (iPad, macOS), and acronyms.
 */
export function toTitleCase(text: string, customWordsRaw = ""): string {
  if (!text.trim()) return text;
  const lexicon = buildPreservedLexicon(customWordsRaw);

  const chunks: Array<{ text: string; protected: boolean }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  PROTECTED_TOKEN_REGEX.lastIndex = 0;

  while ((match = PROTECTED_TOKEN_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      chunks.push({ text: text.slice(lastIndex, match.index), protected: false });
    }
    chunks.push({ text: match[0], protected: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    chunks.push({ text: text.slice(lastIndex), protected: false });
  }

  return chunks
    .map((chunk, idx) => {
      if (chunk.protected) return chunk.text;
      return titleCaseSegment(
        chunk.text,
        lexicon,
        idx === 0,
        idx === chunks.length - 1
      );
    })
    .join("");
}

/**
 * Strips outer Markdown bold/italic wrappers (e.g. **Heading**, *Heading*, __Heading__, ***Heading***).
 */
export function stripOuterEmphasis(text: string): string {
  let res = text.trim();
  let changed = true;
  while (changed) {
    changed = false;
    if (res.startsWith("***") && res.endsWith("***") && res.length > 6) {
      res = res.slice(3, -3).trim();
      changed = true;
    } else if (res.startsWith("**") && res.endsWith("**") && res.length > 4) {
      res = res.slice(2, -2).trim();
      changed = true;
    } else if (res.startsWith("__") && res.endsWith("__") && res.length > 4) {
      res = res.slice(2, -2).trim();
      changed = true;
    } else if (
      res.startsWith("*") &&
      res.endsWith("*") &&
      !res.startsWith("**") &&
      res.length > 2
    ) {
      res = res.slice(1, -1).trim();
      changed = true;
    } else if (
      res.startsWith("_") &&
      res.endsWith("_") &&
      !res.startsWith("__") &&
      res.length > 2
    ) {
      res = res.slice(1, -1).trim();
      changed = true;
    }
  }
  return res;
}

function formatNodeText(
  text: string,
  isHeading: boolean,
  settings: PureNodeSettings
): string {
  let result = text.trim();

  if (isHeading) {
    result = stripOuterEmphasis(result);
  }

  if (settings.standardizeTitleCase) {
    const wasBold =
      !isHeading && result.startsWith("**") && result.endsWith("**") && result.length > 4;
    if (wasBold) {
      result = `**${toTitleCase(result.slice(2, -2), settings.standardizeCustomWords)}**`;
    } else {
      result = toTitleCase(result, settings.standardizeCustomWords);
    }
  }

  return result;
}

/**
 * Standardizes an in-memory MindMapDocument according to user settings.
 * Returns the number of nodes modified.
 */
export function standardizeDocument(
  doc: MindMapDocument,
  settings: PureNodeSettings,
  dryRun = false
): number {
  let changedCount = 0;

  const walk = (node: MindNode, depth: number, parent: MindNode | null) => {
    let nodeChanged = false;
    let effectiveOrigin = node.origin;
    let effectiveHeadingLevel = node.headingLevel;

    // 1. Root is always an H1 heading (never a Markdown task bullet)
    if (
      depth === 0 &&
      (node.origin !== "heading" || node.headingLevel !== 1 || node.isTask)
    ) {
      effectiveOrigin = "heading";
      effectiveHeadingLevel = 1;
      if (!dryRun) {
        node.origin = "heading";
        node.headingLevel = 1;
        node.isTask = undefined;
        node.taskChecked = undefined;
      }
      nodeChanged = true;
    }

    // 2. Task nodes must always be list items so - [ ] / - [x] persists cleanly in Markdown
    if (depth > 0 && node.isTask && effectiveOrigin !== "list") {
      effectiveOrigin = "list";
      effectiveHeadingLevel = undefined;
      if (!dryRun) {
        node.origin = "list";
        node.headingLevel = undefined;
      }
      nodeChanged = true;
    }

    // 3. Auto Outline: keep Markdown hierarchy clean and 100% round-trip safe
    if (depth > 0 && settings.standardizeHeadingsToBullets) {
      if (depth === 1 && parent) {
        const rootHasAnyTask = parent.children.some((c) => Boolean(c.isTask));
        const rootHasAnyGrandchild = parent.children.some((c) => c.children.length > 0);
        const useSectionHeadings = !rootHasAnyTask && rootHasAnyGrandchild;

        if (useSectionHeadings) {
          if (effectiveOrigin !== "heading" || effectiveHeadingLevel !== 2) {
            effectiveOrigin = "heading";
            effectiveHeadingLevel = 2;
            if (!dryRun) {
              node.origin = "heading";
              node.headingLevel = 2;
            }
            nodeChanged = true;
          }
        } else if (effectiveOrigin !== "list" || effectiveHeadingLevel !== undefined) {
          effectiveOrigin = "list";
          effectiveHeadingLevel = undefined;
          if (!dryRun) {
            node.origin = "list";
            node.headingLevel = undefined;
          }
          nodeChanged = true;
        }
      } else if (depth >= 2 && (effectiveOrigin !== "list" || effectiveHeadingLevel !== undefined)) {
        effectiveOrigin = "list";
        effectiveHeadingLevel = undefined;
        if (!dryRun) {
          node.origin = "list";
          node.headingLevel = undefined;
        }
        nodeChanged = true;
      }
    }

    const isHeading = effectiveOrigin === "heading";
    const nextText = formatNodeText(node.text, isHeading, settings);
    if (nextText !== node.text) {
      if (!dryRun) {
        node.text = nextText;
      }
      nodeChanged = true;
    }

    if (nodeChanged) {
      changedCount += 1;
    }

    for (const child of node.children) {
      walk(child, depth + 1, node);
    }
  };

  for (const root of doc.roots) {
    walk(root, 0, null);
  }

  if (!dryRun && changedCount > 0) {
    assignMetaKeys(doc.roots);
  }

  return changedCount;
}

/**
 * Lossless line-level Markdown standardizer for vault files on disk.
 * Preserves YAML frontmatter, fenced code blocks, paragraph notes, and visual
 * metadata verbatim; returns rawContent unchanged when changedCount === 0.
 */
export function standardizeMarkdownText(
  rawContent: string,
  settings: PureNodeSettings
): { content: string; changedCount: number } {
  const lineEnding = rawContent.includes("\r\n") ? "\r\n" : "\n";
  const lines = rawContent.replace(/\r\n/g, "\n").split("\n");

  let startIdx = 0;
  if (lines.length > 0 && lines[0].trim() === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        startIdx = i + 1;
        break;
      }
    }
  }

  let changedCount = 0;
  let inFence = false;
  let inLegacyMeta = false;
  const outLines = lines.slice(0, startIdx);

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      outLines.push(line);
      continue;
    }
    if (/^%%\s*pure-node-data\b/.test(trimmed)) {
      inLegacyMeta = true;
      outLines.push(line);
      continue;
    }
    if (inLegacyMeta) {
      if (/^%%\s*$/.test(trimmed)) {
        inLegacyMeta = false;
      }
      outLines.push(line);
      continue;
    }
    if (inFence || !trimmed) {
      outLines.push(line);
      continue;
    }

    const headingMatch = line.match(/^(\s*)(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const [, indent, hashes, rawText] = headingMatch;
      const level = hashes.length;
      let replaced = line;

      if (level <= 2) {
        const formatted = formatNodeText(rawText, true, settings);
        replaced = `${hashes} ${formatted}`;
      } else if (settings.standardizeHeadingsToBullets) {
        const bulletIndent = "  ".repeat(level - 3);
        const formatted = formatNodeText(rawText, true, settings);
        replaced = `${indent}${bulletIndent}- ${formatted}`;
      } else {
        const formatted = formatNodeText(rawText, true, settings);
        replaced = `${indent}${hashes} ${formatted}`;
      }

      if (replaced !== line) {
        changedCount += 1;
      }
      outLines.push(replaced);
      continue;
    }

    const listMatch = line.match(/^(\s*)(?:([-*+])|(\d+\.))\s+(.*)$/);
    if (listMatch) {
      const [, indent, bulletMarker, orderedMarker, rest] = listMatch;
      const taskMatch = rest.match(/^(\[[ xX]\])\s+(.*)$/);
      let replaced = line;

      if (taskMatch) {
        const [, checkbox, itemText] = taskMatch;
        const formatted = formatNodeText(itemText, false, settings);
        const marker = orderedMarker ? orderedMarker : "-";
        replaced = `${indent}${marker} ${checkbox} ${formatted}`;
      } else {
        const formatted = formatNodeText(rest, false, settings);
        const marker = orderedMarker ? orderedMarker : bulletMarker === "-" ? "-" : "-";
        replaced = `${indent}${marker} ${formatted}`;
      }

      if (replaced !== line) {
        changedCount += 1;
      }
      outLines.push(replaced);
      continue;
    }

    outLines.push(line);
  }

  if (changedCount === 0) {
    return { content: rawContent, changedCount: 0 };
  }

  return {
    content: outLines.join(lineEnding),
    changedCount
  };
}

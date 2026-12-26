import { MindMapDocument, MindNode, PureNodeSettings } from "./types";
import { assignMetaKeys } from "./parser";

const SMALL_WORDS = new Set<string>([
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "in",
  "nor",
  "of",
  "on",
  "or",
  "so",
  "the",
  "to",
  "up",
  "yet",
  "about",
  "above",
  "across",
  "after",
  "against",
  "along",
  "amid",
  "among",
  "anti",
  "around",
  "before",
  "behind",
  "below",
  "beneath",
  "beside",
  "between",
  "beyond",
  "concerning",
  "despite",
  "down",
  "during",
  "except",
  "excepting",
  "following",
  "from",
  "inside",
  "into",
  "like",
  "minus",
  "near",
  "off",
  "onto",
  "opposite",
  "outside",
  "over",
  "past",
  "per",
  "plus",
  "regarding",
  "round",
  "since",
  "through",
  "toward",
  "towards",
  "under",
  "underneath",
  "unlike",
  "until",
  "upon",
  "versus",
  "via",
  "with",
  "within",
  "without"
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
 * Wraps text in **...** if not already wrapped in outer bold markers.
 */
export function ensureBoldWrapped(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return text;
  if (trimmed.startsWith("**") && trimmed.endsWith("**") && trimmed.length > 4) {
    return trimmed;
  }
  return `**${trimmed}**`;
}

function formatNodeText(
  text: string,
  shouldBold: boolean,
  settings: PureNodeSettings
): string {
  let result = text.trim();
  const wasBold =
    result.startsWith("**") && result.endsWith("**") && result.length > 4;

  if (settings.standardizeTitleCase) {
    if (wasBold) {
      result = `**${toTitleCase(result.slice(2, -2), settings.standardizeCustomWords)}**`;
    } else {
      result = toTitleCase(result, settings.standardizeCustomWords);
    }
  }

  if (shouldBold && settings.standardizeBoldHeadings) {
    result = ensureBoldWrapped(result);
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

  const walk = (node: MindNode, depth: number) => {
    let nodeChanged = false;
    let effectiveOrigin = node.origin;
    let effectiveHeadingLevel = node.headingLevel;

    if (
      settings.standardizeHeadingsToBullets &&
      node.origin === "heading" &&
      (depth >= 2 || (node.headingLevel ?? 1) >= 3)
    ) {
      effectiveOrigin = "list";
      effectiveHeadingLevel = undefined;
      if (!dryRun) {
        node.origin = "list";
        node.headingLevel = undefined;
      }
      nodeChanged = true;
    }

    const isRootOrMainBranchHeading =
      effectiveOrigin === "heading" &&
      (depth === 0 || (depth === 1 && (effectiveHeadingLevel ?? 2) <= 2));

    const nextText = formatNodeText(node.text, isRootOrMainBranchHeading, settings);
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
      walk(child, depth + 1);
    }
  };

  for (const root of doc.roots) {
    walk(root, 0);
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
        const formatted = formatNodeText(rawText, false, settings);
        replaced = `${indent}${bulletIndent}- ${formatted}`;
      } else {
        const formatted = formatNodeText(rawText, false, settings);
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

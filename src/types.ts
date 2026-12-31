import type { PureAiSkill } from "./aiKit/pureAiTypes";

export type ShapeFamilyId = "basic" | "geometric" | "sun" | "space" | "signs";

export type NodeShape =
  // Basic (12)
  | "rounded"
  | "pill"
  | "rectangle"
  | "oval"
  | "circle"
  | "line"
  | "line-dashed"
  | "cloud"
  | "diamond"
  | "hexagon"
  | "honeycomb"
  | "octagon"
  // Geometric family (8)
  | "triangle"
  | "right-triangle"
  | "pentagon"
  | "parallelogram"
  | "arrow-right"
  | "arrow-double"
  | "callout-oval"
  | "callout-rect"
  // Sun & Stars family (8)
  | "sun-classic"
  | "sun-wavy"
  | "sun-burst"
  | "sun-eclipse"
  | "sun-scallop"
  | "sun-ticks"
  | "star"
  | "star-badge"
  // Space family (8)
  | "moon-clouds"
  | "space-orbit"
  | "space-alien"
  | "space-planet"
  | "space-solar"
  | "space-rocket"
  | "space-saucer"
  | "space-ufo"
  // Signs family (8)
  | "sign-stop"
  | "sign-yield"
  | "sign-warning"
  | "sign-interstate"
  | "sign-route"
  | "sign-post-right"
  | "sign-banner"
  | "sign-crossroad"
  // Legacy / compatibility aliases
  | "space-constellation"
  | "space-comet"
  | "space-quantum"
  | "star-needle"
  | "star-trio"
  | "moon-triple"
  | "moon-phases"
  | "space-moon"
  | "sun-sunrise"
  | "sun-dotted"
  | "space-star-rounded"
  | "space-star-6"
  | "space-sparkle"
  | "space-starburst"
  | "sign-post-left";

export type LayoutMode =
  | "mindmap"
  | "right"
  | "left"
  | "radial"
  | "line"
  | "logic"
  | "vertical"
  | "orgchart"
  | "flowchart"
  | "timeline"
  | "fishbone"
  | "columns";

export type BranchLineStyle = "tapered" | "uniform" | "dashed";

export type NodeFillMode = "none" | "soft" | "solid";

export type MapColorScheme = "auto" | "light" | "dark";

export type MapShadowLevel = "off" | "soft" | "raised";

export type MapFontId = "default" | "rounded" | "serif" | "geometric" | "chalk" | "mono";

export type BorderWeight = "thin" | "normal" | "bold";

export type ThemeId =
  | "classic"
  | "nordic"
  | "warm-earth"
  | "ocean"
  | "monochrome";

export type AiProvider = "gemini" | "openai" | "anthropic";

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  gemini: "gemini-2.5-flash",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest"
};

export type MarkdownOrigin = "heading" | "list";

export type StickerPosition = "above" | "left" | "right" | "below";

export interface NodeSticker {
  type: "lucide" | "emoji";
  value: string;
  size?: number;
  /** Optional explicit hex color for Lucide icons; undefined = Auto (branch color) */
  color?: string;
  position?: StickerPosition;
  /** When true, hides the node text on the canvas so the node renders as icon/emoji only */
  hideText?: boolean;
}

export interface NodeStyle {
  shape?: NodeShape;
  branchColor?: string;
  fillMode?: NodeFillMode;
  fillColor?: string;
  borderColor?: string;
  borderWeight?: BorderWeight;
  hideBorder?: boolean;
  hideTaskIndicator?: boolean;
  hideCountBadge?: boolean;
  halo?: boolean;
  textColor?: string;
  lineStyle?: BranchLineStyle;
  customWidth?: number;
  customHeight?: number;
  sticker?: NodeSticker;
}

export interface MindNode {
  id: string;
  /** Stable key used to match visual metadata across Markdown round-trips */
  metaKey: string;
  text: string;
  /** Optional multi-line note attached to the node */
  note?: string;
  /** Whether the node originated as a Markdown heading or bullet */
  origin: MarkdownOrigin;
  /** Original heading level (1..6) if origin === "heading" */
  headingLevel?: number;
  /** Whether the node is a Markdown task (- [ ] / - [x]) */
  isTask?: boolean;
  taskChecked?: boolean;
  /** List marker style when origin === "list" and not a task */
  listStyle?: "bullet" | "ordered";
  /** Visual tags displayed as pills on the node */
  visualTags?: string[];
  /** Optional label displayed on the incoming branch from parent (e.g. Yes / No in Flowchart) */
  edgeLabel?: string;
  /** Collapsed branch state (hides all children) */
  collapsed?: boolean;
  /** Selectively hidden/folded into parent's count badge */
  hidden?: boolean;
  /** Optional per-root override to hide completed tasks under this root */
  hideCompletedTasks?: boolean;
  /** Which side of the root this level-1 branch sits on in balanced mindmap mode */
  side?: "left" | "right";
  /** Manual drag offset relative to auto-layout position */
  manualOffset?: { dx: number; dy: number };
  /** Absolute position for detached/secondary root nodes */
  rootPosition?: { x: number; y: number };
  style: NodeStyle;
  children: MindNode[];
}

export interface NodeConnection {
  id: string;
  fromKey: string;
  toKey: string;
  label?: string;
  color?: string;
}

export interface MindMapDocument {
  /** Raw YAML frontmatter block including --- delimiters, if present */
  frontmatter: string;
  /** One or more root trees on the canvas */
  roots: MindNode[];
  layout: LayoutMode;
  theme: ThemeId;
  defaultLineStyle: BranchLineStyle;
  backgroundColor?: string;
  /** Optional per-map Outline sidebar background color */
  outlineColor?: string;
  /** Optional canvas light/dark override ("auto" follows Obsidian) */
  colorScheme?: MapColorScheme;
  /** When true, renders flat vector shapes without drop shadows (legacy alias for shadowLevel: "off") */
  flatStyle?: boolean;
  /** Node elevation shadow preset ("off" | "soft" | "raised"; defaults to "soft") */
  shadowLevel?: MapShadowLevel;
  /** Map-wide default shape border thickness ("thin" | "normal" | "bold"; defaults to "normal") */
  borderWeight?: BorderWeight;
  /** Optional per-map canvas font preset ("default" follows Obsidian interface font) */
  fontFamily?: MapFontId;
  /** Optional per-map canvas dot grid visibility */
  showBackgroundDots?: boolean;
  /** Optional per-map collapsed branch count badge visibility */
  showBranchCounts?: boolean;
  /** Optional per-map Outline indentation guides visibility */
  showOutlineGuides?: boolean;
  /** Optional per-map hide completed tasks toggle */
  hideCompletedTasks?: boolean;
  /** Optional view-only depth limit (1 = root only, 2 = 2 levels, undefined/0 = all levels) */
  maxDepth?: number;
  connections: NodeConnection[];
}

export interface NodeVisualMeta {
  shape?: NodeShape;
  branchColor?: string;
  fillMode?: NodeFillMode;
  fillColor?: string;
  borderColor?: string;
  borderWeight?: BorderWeight;
  hideBorder?: boolean;
  hideTaskIndicator?: boolean;
  hideCountBadge?: boolean;
  halo?: boolean;
  textColor?: string;
  lineStyle?: BranchLineStyle;
  customWidth?: number;
  customHeight?: number;
  sticker?: NodeSticker;
  collapsed?: boolean;
  hidden?: boolean;
  hideCompletedTasks?: boolean;
  side?: "left" | "right";
  manualOffset?: { dx: number; dy: number };
  rootPosition?: { x: number; y: number };
  visualTags?: string[];
  edgeLabel?: string;
}

export interface SerializedVisualData {
  version: number;
  layout?: LayoutMode;
  theme?: ThemeId;
  defaultLineStyle?: BranchLineStyle;
  backgroundColor?: string;
  outlineColor?: string;
  colorScheme?: MapColorScheme;
  flatStyle?: boolean;
  shadowLevel?: MapShadowLevel;
  borderWeight?: BorderWeight;
  fontFamily?: MapFontId;
  showBackgroundDots?: boolean;
  showBranchCounts?: boolean;
  showOutlineGuides?: boolean;
  hideCompletedTasks?: boolean;
  maxDepth?: number;
  nodes?: Record<string, NodeVisualMeta>;
  connections?: NodeConnection[];
}

export interface LayoutNodeBox {
  node: MindNode;
  parentId: string | null;
  rootId: string;
  depth: number;
  /** Center X in canvas world coordinates */
  x: number;
  /** Center Y in canvas world coordinates */
  y: number;
  width: number;
  height: number;
  /** Effective resolved branch color */
  color: string;
  /** Resolved side relative to root */
  side: "left" | "right" | "center";
  /** Hidden descendants count when collapsed */
  hiddenCount: number;
}

export interface PureNodeSettings {
  defaultLayout: LayoutMode;
  defaultTheme: ThemeId;
  defaultFont: MapFontId;
  defaultShape: NodeShape;
  defaultLineStyle: BranchLineStyle;
  defaultShadow: MapShadowLevel;
  defaultBorderWeight: BorderWeight;
  showBackgroundDots: boolean;
  showBranchCounts: boolean;
  showOutlineGuides: boolean;
  hideCompletedTasks: boolean;
  autoOpenPureNode: boolean;
  mindMapsFolder: string;
  showOutlineByDefault: boolean;
  outlineWidth?: number;
  outlineColor?: string;
  showInspectorByDefault: boolean;
  aiProvider: AiProvider;
  aiApiKey: string;
  aiModel: string;
  aiSkills?: PureAiSkill[];
  autoStandardizeOnSave: boolean;
  standardizeTitleCase: boolean;
  standardizeHeadingsToBullets: boolean;
  standardizeCustomWords: string;
}

export const DEFAULT_SETTINGS: PureNodeSettings = {
  defaultLayout: "mindmap",
  defaultTheme: "classic",
  defaultFont: "default",
  defaultShape: "rounded",
  defaultLineStyle: "tapered",
  defaultShadow: "soft",
  defaultBorderWeight: "normal",
  showBackgroundDots: true,
  showBranchCounts: true,
  showOutlineGuides: false,
  hideCompletedTasks: false,
  autoOpenPureNode: true,
  mindMapsFolder: "",
  showOutlineByDefault: false,
  showInspectorByDefault: true,
  aiProvider: "gemini",
  aiApiKey: "",
  aiModel: DEFAULT_AI_MODELS.gemini,
  autoStandardizeOnSave: false,
  standardizeTitleCase: true,
  standardizeHeadingsToBullets: true,
  standardizeCustomWords: ""
};

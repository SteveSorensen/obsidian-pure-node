import type { PureAiSkill } from "./aiKit/pureAiTypes";

export type NodeShape =
  | "rounded"
  | "pill"
  | "rectangle"
  | "oval"
  | "circle"
  | "diamond"
  | "cloud"
  | "star"
  | "line"
  | "hexagon"
  | "honeycomb"
  | "octagon";

export type LayoutMode =
  | "mindmap"
  | "right"
  | "left"
  | "radial"
  | "brace"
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

export interface NodeStyle {
  shape?: NodeShape;
  branchColor?: string;
  fillMode?: NodeFillMode;
  fillColor?: string;
  borderColor?: string;
  hideBorder?: boolean;
  halo?: boolean;
  textColor?: string;
  lineStyle?: BranchLineStyle;
  customWidth?: number;
  customHeight?: number;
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
  /** Collapsed branch state */
  collapsed?: boolean;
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
  /** Optional canvas light/dark override ("auto" follows Obsidian) */
  colorScheme?: MapColorScheme;
  /** When true, renders flat vector shapes without drop shadows */
  flatStyle?: boolean;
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
  hideBorder?: boolean;
  halo?: boolean;
  textColor?: string;
  lineStyle?: BranchLineStyle;
  customWidth?: number;
  customHeight?: number;
  collapsed?: boolean;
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
  colorScheme?: MapColorScheme;
  flatStyle?: boolean;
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
  defaultShape: NodeShape;
  defaultLineStyle: BranchLineStyle;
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
  standardizeBoldHeadings: boolean;
  standardizeHeadingsToBullets: boolean;
  standardizeCustomWords: string;
}

export const DEFAULT_SETTINGS: PureNodeSettings = {
  defaultLayout: "mindmap",
  defaultTheme: "classic",
  defaultShape: "rounded",
  defaultLineStyle: "tapered",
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
  standardizeBoldHeadings: true,
  standardizeHeadingsToBullets: true,
  standardizeCustomWords: ""
};

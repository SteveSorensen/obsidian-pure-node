import { Menu, MenuItem, Modal, Notice, TFile, TextFileView, WorkspaceLeaf, setIcon } from "obsidian";
import type PureNodePlugin from "./main";
import {
  BorderWeight,
  BranchLineStyle,
  LayoutMode,
  LayoutNodeBox,
  MapColorScheme,
  MapFontId,
  MapShadowLevel,
  MindMapDocument,
  MindNode,
  NodeFillMode,
  NodeShape,
  NodeStyle,
  StickerPosition
} from "./types";
import {
  assignMetaKeys,
  createNodeId,
  parseMarkdownToDocument,
  serializeDocumentToMarkdown
} from "./parser";
import { shouldAutoStandardizeFile, standardizeDocument } from "./standardizer";
import {
  computeLayout,
  countDescendants,
  getDocumentMaxDepth,
  isNodeHiddenByCompletedFilter,
  measureNodeSize
} from "./layout";
import {
  NODE_SHAPES,
  appendLayoutIconSvg,
  buildBranchPath,
  buildConnectionPath,
  buildHorizontalOrthogonalBranchPath,
  buildNodeShapePath,
  buildOrthogonalBranchPath,
  buildOrthogonalConnectionPath,
  appendShapePreviewSvg
} from "./shapes";
import { MAP_FONTS, THEMES, getThemeVariant, resolveMapFontStack } from "./themes";
import { HistoryStack } from "./history";
import {
  AiNodeDraft,
  AiPromptResult,
  isAiEnabled,
  isDesktopAiAvailable,
  runMindMapAiPrompt
} from "./ai";
import { MIND_MAP_AI_SKILLS, PureNodeAiModal } from "./aiModal";
import { DEFAULT_AI_MODELS } from "./types";
import { NodeIconModal } from "./iconModal";

export const VIEW_TYPE_PURE_NODE = "pure-node-view";

const SVG_NS = "http://www.w3.org/2000/svg";
let nextSvgInstanceId = 0;

interface CapacitorStatusBarPlugin {
  hide?: () => Promise<void> | void;
  show?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    Plugins?: {
      StatusBar?: CapacitorStatusBarPlugin;
    };
  };
}

export function setNativeStatusBarHidden(hidden: boolean): void {
  const capWin: CapacitorWindow = window;
  const statusBar = capWin.Capacitor?.Plugins?.StatusBar;
  if (!statusBar) return;
  try {
    const result = hidden ? statusBar.hide?.() : statusBar.show?.();
    if (result && typeof result.catch === "function") {
      void result.catch(() => {});
    }
  } catch {
    // Ignore when native StatusBar control is unavailable on this platform
  }
}

export class PureNodeView extends TextFileView {
  private plugin: PureNodePlugin;
  private doc: MindMapDocument;
  private history = new HistoryStack(60);
  private bodyThemeObserver: MutationObserver | null = null;
  private readonly svgInstanceId = ++nextSvgInstanceId;

  // Viewport transform
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private hasFittedOnce = false;

  // Selection & UI state
  private selectedNodeId: string | null = null;
  private selectedNodeIds = new Set<string>();
  private editingNodeId: string | null = null;
  private editingOutlineNodeId: string | null = null;
  private selectMode = false;
  private immersiveMode = false;
  private showOutline = false;
  private viewPopoverOpen = false;
  private layoutDropdownOpen = false;
  private themeDropdownOpen = false;
  private fontDropdownOpen = false;
  private shapeDropdownOpen = false;
  private stickerDropdownOpen = false;
  private mapAdvancedOpen = false;
  private nodeAdvancedOpen = false;
  private viewPopoverTab: "map" | "node" = "map";
  private expandedOverrideIds = new Set<string>();
  private connectSourceId: string | null = null;
  private static readonly COMPLETING_HOLD_MS = 650;
  private static readonly COMPLETING_FADE_MS = 350;
  private completingNodeIds = new Set<string>();
  private fadingNodeIds = new Set<string>();
  private completingTimers = new Map<
    string,
    { holdTimer: number | null; fadeTimer: number | null }
  >();

  // Layout cache
  private boxes: LayoutNodeBox[] = [];
  private boxMap = new Map<string, LayoutNodeBox>();

  // DOM refs
  private rootEl!: HTMLDivElement;
  private workspaceEl!: HTMLDivElement;
  private outlineEl!: HTMLDivElement;
  private outlineResizerEl!: HTMLDivElement;
  private stageEl!: HTMLDivElement;
  private worldEl!: HTMLDivElement;
  private svgEl!: SVGSVGElement;
  private htmlLayerEl!: HTMLDivElement;
  private floatingActionsEl!: HTMLDivElement;
  private viewPopoverEl!: HTMLDivElement;
  private touchBarEl!: HTMLDivElement;
  private aiBarEl!: HTMLDivElement;
  private aiBarOpen = false;
  private aiBarDismissed = false;
  private aiIncludeStickers = true;
  private aiSelectedSkillId = "";
  private aiDraftPrompt = "";
  private aiRunning: { seq: number; label: string } | null = null;
  private aiRequestSeq = 0;
  private bannerEl!: HTMLDivElement;
  private pureTasksActionEl: HTMLElement | null = null;

  // Drag state
  private dragState:
    | {
        mode: "pan";
        startClientX: number;
        startClientY: number;
        startPanX: number;
        startPanY: number;
      }
    | {
        mode: "node";
        nodeId: string;
        startClientX: number;
        startClientY: number;
        dragNodes: Array<{
          id: string;
          isRoot: boolean;
          origDx: number;
          origDy: number;
          origRootPos?: { x: number; y: number };
        }>;
        wasAlreadyMultiSelected: boolean;
        moved: boolean;
        dropTargetId: string | null;
        hoverCandidateId: string | null;
        hoverHoldTimer: number | null;
        isTouch: boolean;
        lockedRootY: Map<string, number>;
      }
    | {
        mode: "add-child";
        parentId: string;
        side?: "left" | "right";
        color: string;
        startClientX: number;
        startClientY: number;
        moved: boolean;
        ghostPathEl: SVGPathElement | null;
        ghostNodeEl: HTMLDivElement | null;
        dropWorldX: number;
        dropWorldY: number;
      }
    | {
        mode: "marquee";
        startClientX: number;
        startClientY: number;
        curClientX: number;
        curClientY: number;
        additive: boolean;
        marqueeEl: HTMLDivElement;
      }
    | {
        mode: "resize";
        nodeId: string;
        startClientX: number;
        startClientY: number;
        targets: Array<{
          id: string;
          startW: number;
          startH: number;
          keepSquare: boolean;
        }>;
        moved: boolean;
      }
    | null = null;

  private isSavingInternally = false;
  private isDirty = false;
  private saveTimer: number | null = null;
  private longPressTimer: number | null = null;
  private lastNodeClick: { nodeId: string; time: number } | null = null;
  private tooltipEl: HTMLDivElement | null = null;
  private tooltipTimer: number | null = null;
  private tooltipHideTimer: number | null = null;
  private activeMenu: Menu | null = null;
  private lastMenuOpenTime = 0;
  private displayPopoverEl: HTMLDivElement | null = null;
  private displayPopoverCleanup: (() => void) | null = null;
  private activeTouchPointers = new Map<number, { x: number; y: number; lastSeen: number }>();
  private pinchState: {
    startDist: number;
    startZoom: number;
    startMidX: number;
    startMidY: number;
    startPanX: number;
    startPanY: number;
  } | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: PureNodePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.showOutline = plugin.settings.showOutlineByDefault;
    this.doc = parseMarkdownToDocument("", "Mind Map", plugin.settings);
  }

  public getViewType(): string {
    return VIEW_TYPE_PURE_NODE;
  }

  public getDisplayText(): string {
    return this.file ? this.file.basename : "Pure Node";
  }

  public getIcon(): string {
    return "git-fork";
  }

  private shouldAutoStandardizeCurrentFile(): boolean {
    return shouldAutoStandardizeFile(this.file?.path, this.plugin.settings);
  }

  public getViewData(): string {
    if (
      this.shouldAutoStandardizeCurrentFile() &&
      !this.editingNodeId &&
      !this.editingOutlineNodeId
    ) {
      standardizeDocument(this.doc, this.plugin.settings);
    }
    return serializeDocumentToMarkdown(this.doc);
  }

  public standardizeCurrentMap(): number {
    if (standardizeDocument(this.doc, this.plugin.settings, true) === 0) {
      return 0;
    }
    let changed = 0;
    this.commitChange(() => {
      changed = standardizeDocument(this.doc, this.plugin.settings);
    });
    return changed;
  }

  public setViewData(data: string, clear: boolean): void {
    if (this.isSavingInternally && !clear) return;
    this.isDirty = false;
    if (clear) {
      this.clearAllCompletingFades();
      this.history.clear();
      this.hasFittedOnce = false;
      this.selectedNodeId = null;
      this.selectedNodeIds.clear();
      this.editingNodeId = null;
      this.connectSourceId = null;
    }
    this.doc = parseMarkdownToDocument(
      data,
      this.file?.basename ?? "Mind Map",
      this.plugin.settings
    );
    // Only auto-standardize on initial open / view switch (clear === true),
    // never on external refreshes (clear === false) so we never ping-pong with
    // plugins like Obsidian Linter or Sync.
    if (
      clear &&
      this.shouldAutoStandardizeCurrentFile() &&
      standardizeDocument(this.doc, this.plugin.settings, true) > 0
    ) {
      standardizeDocument(this.doc, this.plugin.settings);
      this.scheduleSave();
    }
    if (
      !document.body.classList.contains("is-mobile") &&
      !this.selectedNodeId &&
      this.doc.roots.length > 0
    ) {
      this.selectOnly(this.doc.roots[0].id);
    }
    this.renderAll();
    this.updatePureTasksHeaderState();
    if (!this.hasFittedOnce) {
      window.requestAnimationFrame(() => {
        this.zoomToFit(1.25);
        this.hasFittedOnce = true;
      });
    }
  }

  public clear(): void {
    this.clearAllCompletingFades();
    this.history.clear();
    this.selectedNodeId = null;
    this.selectedNodeIds.clear();
    this.editingNodeId = null;
  }

  public async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("pure-node-view-container");

    // Prevent Obsidian Mobile's workspace horizontal swipe gesture from opening
    // the left/right sidebars anywhere inside the Pure Node view.
    const stopMobileDrawerSwipe = (e: TouchEvent) => {
      if (!document.body.classList.contains("is-mobile")) return;
      e.stopPropagation();
    };
    this.registerDomEvent(this.contentEl, "touchstart", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchmove", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchend", stopMobileDrawerSwipe, { passive: true });
    this.registerDomEvent(this.contentEl, "touchcancel", stopMobileDrawerSwipe, { passive: true });

    // Optional Pure Tasks integration: show Task View icon when Pure Tasks plugin is installed
    const pluginsApi = (
      this.app as unknown as {
        plugins?: {
          enabledPlugins?: Set<string>;
          getPlugin?: (id: string) => unknown;
        };
      }
    ).plugins;
    const hasPureTasks = Boolean(
      pluginsApi?.enabledPlugins?.has("pure-tasks") || pluginsApi?.getPlugin?.("pure-tasks")
    );
    if (hasPureTasks) {
      this.pureTasksActionEl = this.addAction("check-circle-2", "Add to Pure Tasks", (evt) => {
        void (async () => {
          if (!this.file) return;
          await this.flushSave();
          const ptPlugin = pluginsApi?.getPlugin?.("pure-tasks") as
            | {
                handleOpenFileInPureTasks?: (
                  file: TFile,
                  evt?: MouseEvent,
                  opts?: { inPlace?: boolean }
                ) => Promise<void>;
              }
            | undefined;
          if (ptPlugin?.handleOpenFileInPureTasks) {
            await ptPlugin.handleOpenFileInPureTasks(this.file, evt, { inPlace: true });
            this.updatePureTasksHeaderState();
          }
        })();
      });
      this.pureTasksActionEl.addClass("pn-pt-header-action");
    }

    // Header action to switch to Markdown view
    this.addAction("file-text", "Switch to Markdown View", () => {
      void (async () => {
        await this.flushSave();
        await this.save();
        await this.plugin.switchLeafToMarkdown(this.leaf);
      })();
    });

    this.rootEl = this.contentEl.createDiv({ cls: "pn-root" });
    this.tooltipEl = this.rootEl.createDiv({ cls: "pn-tooltip", attr: { role: "tooltip" } });
    this.tooltipEl.addEventListener("pointerenter", () => {
      if (this.tooltipHideTimer !== null) {
        window.clearTimeout(this.tooltipHideTimer);
        this.tooltipHideTimer = null;
      }
    });
    this.tooltipEl.addEventListener("pointerleave", () => {
      this.scheduleHideTooltip(120);
    });
    this.tooltipEl.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.bannerEl = this.rootEl.createDiv({ cls: "pn-connect-banner pn-hidden" });
    this.workspaceEl = this.rootEl.createDiv({ cls: "pn-workspace" });
    if (this.plugin.settings.outlineWidth) {
      this.workspaceEl.setCssProps({ "--pn-outline-w": `${this.plugin.settings.outlineWidth}px` });
    }

    this.outlineEl = this.workspaceEl.createDiv({ cls: "pn-outline-panel" });
    this.outlineResizerEl = this.workspaceEl.createDiv({
      cls: "pn-outline-resizer"
    });
    this.attachTooltip(this.outlineResizerEl, {
      title: "Resize Outline",
      subtitle: "Drag left to hide · Double-click to reset"
    });
    this.attachOutlineResizer();

    this.stageEl = this.workspaceEl.createDiv({ cls: "pn-stage" });
    this.stageEl.tabIndex = 0;

    this.worldEl = this.stageEl.createDiv({ cls: "pn-world" });

    this.svgEl = document.createElementNS(SVG_NS, "svg");
    this.svgEl.setAttribute("class", "pn-svg-layer");
    this.worldEl.appendChild(this.svgEl);

    this.htmlLayerEl = this.worldEl.createDiv({ cls: "pn-html-layer" });

    this.floatingActionsEl = this.stageEl.createDiv({ cls: "pn-floating-actions" });
    this.floatingActionsEl.onpointerdown = (e) => e.stopPropagation();

    this.viewPopoverEl = this.stageEl.createDiv({ cls: "pn-view-popover pn-hidden" });
    this.viewPopoverEl.onpointerdown = (e) => e.stopPropagation();

    this.touchBarEl = this.stageEl.createDiv({ cls: "pn-touch-bar pn-hidden" });
    this.touchBarEl.onpointerdown = (e) => e.stopPropagation();

    this.aiBarEl = this.stageEl.createDiv({ cls: "pn-ai-bar-host pn-hidden" });
    this.aiBarEl.onpointerdown = (e) => e.stopPropagation();



    this.rootEl.addEventListener("pointerdown", (e) => {
      if (!this.viewPopoverOpen) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(".pn-view-popover, .pn-view-toggle-btn")) return;
      this.viewPopoverOpen = false;
      this.renderViewPopover();
      this.renderFloatingActions();
    });

    this.bindStageEvents();
    let lastBodyDark = document.body.classList.contains("theme-dark");
    this.bodyThemeObserver = new MutationObserver(() => {
      const nowDark = document.body.classList.contains("theme-dark");
      if (nowDark !== lastBodyDark) {
        lastBodyDark = nowDark;
        this.renderAll();
      }
    });
    this.bodyThemeObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"]
    });
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        this.renderAll();
      })
    );
    this.renderAll();
  }

  public async onClose(): Promise<void> {
    this.clearAllCompletingFades();
    this.setImmersiveMode(false);
    this.closeDisplayPopover();
    this.hideTooltip();
    if (this.bodyThemeObserver) {
      this.bodyThemeObserver.disconnect();
      this.bodyThemeObserver = null;
    }
    await this.flushSave();
  }

  private hideTooltip(): void {
    if (this.tooltipTimer !== null) {
      window.clearTimeout(this.tooltipTimer);
      this.tooltipTimer = null;
    }
    if (this.tooltipHideTimer !== null) {
      window.clearTimeout(this.tooltipHideTimer);
      this.tooltipHideTimer = null;
    }
    this.tooltipEl?.removeClass("is-visible");
    this.tooltipEl?.removeClass("is-interactive");
  }

  private scheduleHideTooltip(delayMs = 160): void {
    if (this.tooltipTimer !== null) {
      window.clearTimeout(this.tooltipTimer);
      this.tooltipTimer = null;
    }
    if (this.tooltipHideTimer !== null) {
      window.clearTimeout(this.tooltipHideTimer);
    }
    this.tooltipHideTimer = window.setTimeout(() => {
      this.tooltipHideTimer = null;
      this.hideTooltip();
    }, delayMs);
  }

  private buildHiddenPreviewItems(
    nodes: MindNode[],
    fallbackColor: string
  ): {
    items: Array<{
      text: string;
      color?: string;
      isTask?: boolean;
      checked?: boolean;
      indented?: boolean;
      badge?: string;
    }>;
    moreCount: number;
  } {
    const toItem = (n: MindNode, indented = false) => {
      const color = n.style.branchColor || fallbackColor;
      const stats = this.getDescendantTaskStats(n);
      const isParentDone = stats.total > 0 && stats.done === stats.total;
      return {
        text: n.text.replace(/\*\*/g, "").trim() || "Untitled",
        color,
        isTask: Boolean(n.isTask) || isParentDone,
        checked: Boolean(n.isTask ? n.taskChecked : isParentDone),
        indented,
        badge: stats.total > 0 && !isParentDone ? `${stats.done}/${stats.total}` : undefined
      };
    };

    if (nodes.length === 1 && nodes[0].children.length > 0) {
      const parent = nodes[0];
      const childColor = parent.style.branchColor || fallbackColor;
      const children = parent.children;
      const items = [
        toItem(parent, false),
        ...children.slice(0, 5).map((c) => {
          const item = toItem(c, true);
          if (!c.style.branchColor) item.color = childColor;
          return item;
        })
      ];
      return { items, moreCount: Math.max(0, children.length - 5) };
    }

    return {
      items: nodes.slice(0, 6).map((n) => toItem(n, false)),
      moreCount: Math.max(0, nodes.length - 6)
    };
  }

  private showTooltip(
    anchor: HTMLElement,
    spec: {
      title: string;
      subtitle?: string;
      items?: Array<{
        text: string;
        color?: string;
        isTask?: boolean;
        checked?: boolean;
        indented?: boolean;
        badge?: string;
      }>;
      hints?: Array<{ key?: string; label: string; onClick?: () => void }>;
      moreCount?: number;
    }
  ): void {
    const tip = this.tooltipEl;
    if (!tip || !this.rootEl || !anchor.isConnected) return;
    tip.empty();
    const hasItems = Boolean(spec.items && spec.items.length > 0);
    const hasHints = Boolean(spec.hints && spec.hints.length > 0);
    const isInteractive = Boolean(spec.hints?.some((h) => Boolean(h.onClick)));
    const isRich = hasItems || hasHints;
    tip.toggleClass("is-rich", isRich);
    tip.toggleClass("is-interactive", isInteractive);

    if (isRich) {
      const head = tip.createDiv({ cls: "pn-tooltip-head" });
      head.createSpan({ cls: "pn-tooltip-title", text: spec.title });
      if (spec.subtitle) {
        head.createSpan({ cls: "pn-tooltip-sub", text: spec.subtitle });
      }
      if (hasItems && spec.items) {
        const list = tip.createDiv({ cls: "pn-tooltip-list" });
        for (const item of spec.items) {
          const row = list.createDiv({
            cls: `pn-tooltip-item ${item.indented ? "is-indented" : ""}`
          });
          if (item.isTask) {
            const ico = row.createSpan({ cls: "pn-tooltip-check" });
            const ringColor = item.color || "currentColor";
            const checkFg = this.getAutoContrastTextColor(ringColor);
            this.appendTaskCheckSvg(ico, ringColor, Boolean(item.checked), checkFg);
          } else {
            const dot = row.createSpan({ cls: "pn-tooltip-dot" });
            if (item.color) {
              dot.setCssProps({ "--pn-tip-dot": item.color });
            }
          }
          row.createSpan({
            cls: `pn-tooltip-item-text ${item.checked ? "is-done" : ""}`,
            text: item.text
          });
          if (item.badge) {
            row.createSpan({ cls: "pn-tooltip-sub", text: item.badge });
          }
        }
        if (spec.moreCount && spec.moreCount > 0) {
          tip.createDiv({ cls: "pn-tooltip-more", text: `and ${spec.moreCount} more` });
        }
      }
      if (hasHints && spec.hints) {
        const hintsEl = tip.createDiv({ cls: "pn-tooltip-hints" });
        for (const h of spec.hints) {
          if (h.onClick) {
            const action = h.onClick;
            const hBtn = hintsEl.createEl("button", {
              cls: "pn-tooltip-hint-row is-clickable",
              attr: { type: "button" }
            });
            hBtn.createSpan({ cls: "pn-tooltip-hint-label", text: h.label });
            if (h.key) {
              hBtn.createSpan({ cls: "pn-tooltip-hint-key", text: h.key });
            }
            hBtn.onclick = (e) => {
              e.stopPropagation();
              this.hideTooltip();
              action();
            };
          } else {
            const hRow = hintsEl.createDiv({ cls: "pn-tooltip-hint-row" });
            hRow.createSpan({ cls: "pn-tooltip-hint-label", text: h.label });
            if (h.key) {
              hRow.createSpan({ cls: "pn-tooltip-hint-key", text: h.key });
            }
          }
        }
      }
    } else {
      const compact = tip.createDiv({ cls: "pn-tooltip-compact" });
      compact.createSpan({ cls: "pn-tooltip-title", text: spec.title });
      if (spec.subtitle) {
        compact.createSpan({ cls: "pn-tooltip-sub", text: spec.subtitle });
      }
    }

    // Measure and position cleanly within root bounds
    tip.setCssStyles({ left: "0px", top: "0px" });
    const rootRect = this.rootEl.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const pad = 10;
    const gap = 8;

    let left = isRich
      ? anchorRect.left - rootRect.left
      : anchorRect.left - rootRect.left + (anchorRect.width - tipRect.width) / 2;
    let top = anchorRect.bottom - rootRect.top + gap;

    if (left + tipRect.width > rootRect.width - pad) {
      left = rootRect.width - pad - tipRect.width;
    }
    if (left < pad) left = pad;

    if (top + tipRect.height > rootRect.height - pad) {
      const aboveTop = anchorRect.top - rootRect.top - gap - tipRect.height;
      if (aboveTop >= pad) {
        top = aboveTop;
      } else {
        top = Math.max(pad, rootRect.height - pad - tipRect.height);
      }
    }

    tip.setCssStyles({
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`
    });
    tip.addClass("is-visible");
  }

  private attachTooltip(
    el: HTMLElement,
    spec:
      | string
      | {
          title: string;
          subtitle?: string;
          items?: Array<{
            text: string;
            color?: string;
            isTask?: boolean;
            checked?: boolean;
            indented?: boolean;
            badge?: string;
          }>;
          hints?: Array<{ key?: string; label: string; onClick?: () => void }>;
          moreCount?: number;
        },
    delayMs = 240
  ): void {
    const resolved = typeof spec === "string" ? { title: spec } : spec;
    const isInteractive = Boolean(resolved.hints?.some((h) => Boolean(h.onClick)));
    // Avoid setting aria-label or title so Obsidian's built-in tooltip never fires on top of ours
    el.removeAttribute("title");
    el.removeAttribute("aria-label");
    el.addEventListener("pointerenter", (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      this.hideTooltip();
      this.tooltipTimer = window.setTimeout(() => {
        this.tooltipTimer = null;
        this.showTooltip(el, resolved);
      }, delayMs);
    });
    el.addEventListener("pointerleave", () => {
      if (isInteractive) {
        this.scheduleHideTooltip(180);
      } else {
        this.hideTooltip();
      }
    });
    el.addEventListener("pointerdown", () => this.hideTooltip());
  }

  private selectOnly(nodeId: string | null): void {
    this.selectedNodeIds.clear();
    this.selectedNodeId = nodeId;
    if (nodeId) {
      this.selectedNodeIds.add(nodeId);
    }
  }

  private selectAllNodes(): void {
    this.selectedNodeIds.clear();
    for (const b of this.boxes) {
      this.selectedNodeIds.add(b.node.id);
    }
    if (!this.selectedNodeId && this.boxes.length > 0) {
      this.selectedNodeId = this.boxes[0].node.id;
    }
    this.renderAll();
  }

  private getSelectedNodes(): MindNode[] {
    const out: MindNode[] = [];
    for (const id of this.selectedNodeIds) {
      const found = this.findNodeAndParent(id);
      if (found) out.push(found.node);
    }
    if (out.length === 0 && this.selectedNodeId) {
      const found = this.findNodeAndParent(this.selectedNodeId);
      if (found) out.push(found.node);
    }
    return out;
  }

  private isDarkMode(): boolean {
    if (this.doc?.backgroundColor && this.parseHexRgb(this.doc.backgroundColor)) {
      return this.getAutoContrastTextColor(this.doc.backgroundColor) === "#ffffff";
    }
    if (this.doc?.colorScheme === "dark") return true;
    if (this.doc?.colorScheme === "light") return false;
    return document.body.classList.contains("theme-dark");
  }

  private isShowBackgroundDots(): boolean {
    return this.doc?.showBackgroundDots ?? this.plugin.settings.showBackgroundDots;
  }

  private isShowBranchCounts(): boolean {
    return this.doc?.showBranchCounts ?? this.plugin.settings.showBranchCounts !== false;
  }

  private isShowOutlineGuides(): boolean {
    return this.doc?.showOutlineGuides ?? Boolean(this.plugin.settings.showOutlineGuides);
  }

  private isHideCompletedTasks(): boolean {
    return this.doc?.hideCompletedTasks ?? Boolean(this.plugin.settings.hideCompletedTasks);
  }

  private isHideCompletedTasksForRoot(root: MindNode | null | undefined): boolean {
    if (root && typeof root.hideCompletedTasks === "boolean") {
      return root.hideCompletedTasks;
    }
    return this.isHideCompletedTasks();
  }

  private isHideCompletedTasksForNode(nodeId: string): boolean {
    const found = this.findNodeAndParent(nodeId);
    return this.isHideCompletedTasksForRoot(found?.root);
  }

  private isNodeVisuallyFading(node: MindNode, isRoot: boolean): boolean {
    if (isRoot || this.fadingNodeIds.size === 0) return false;
    if (this.fadingNodeIds.has(node.id)) return true;
    if (node.isTask || node.children.length === 0) return false;
    if (!isNodeHiddenByCompletedFilter(node, false)) return false;
    let hasFadingDesc = false;
    let hasHoldingDesc = false;
    const walk = (n: MindNode) => {
      if (this.fadingNodeIds.has(n.id)) hasFadingDesc = true;
      else if (this.completingNodeIds.has(n.id)) hasHoldingDesc = true;
      for (const c of n.children) walk(c);
    };
    walk(node);
    return hasFadingDesc && !hasHoldingDesc;
  }

  private applyFadeClassToNodeElements(nodeId: string): void {
    const escaped = CSS.escape(nodeId);
    const htmlNode = this.htmlLayerEl?.querySelector(`.pn-node[data-node-id="${escaped}"]`);
    htmlNode?.addClass("is-completing-fade");
    const svgGroup = this.svgEl?.querySelector(
      `g.pn-node-shape-group[data-node-id="${escaped}"]`
    );
    svgGroup?.classList.add("is-completing-fade");
    const branchPaths = this.svgEl?.querySelectorAll(
      `path.pn-branch-path[data-child-id="${escaped}"]`
    );
    branchPaths?.forEach((p) => p.classList.add("is-completing-fade"));
    const edgeLabels = this.htmlLayerEl?.querySelectorAll(
      `.pn-edge-label[data-child-id="${escaped}"]`
    );
    edgeLabels?.forEach((lbl) => lbl.addClass("is-completing-fade"));
    const outlineRow = this.outlineEl?.querySelector(
      `.pn-outline-item[data-node-id="${escaped}"]`
    );
    outlineRow?.addClass("is-completing-fade");
  }

  private cancelCompletingFade(nodeId: string): void {
    const entry = this.completingTimers.get(nodeId);
    if (entry) {
      if (entry.holdTimer !== null) window.clearTimeout(entry.holdTimer);
      if (entry.fadeTimer !== null) window.clearTimeout(entry.fadeTimer);
      this.completingTimers.delete(nodeId);
    }
    this.completingNodeIds.delete(nodeId);
    this.fadingNodeIds.delete(nodeId);
  }

  private clearAllCompletingFades(): void {
    for (const entry of this.completingTimers.values()) {
      if (entry.holdTimer !== null) window.clearTimeout(entry.holdTimer);
      if (entry.fadeTimer !== null) window.clearTimeout(entry.fadeTimer);
    }
    this.completingTimers.clear();
    this.completingNodeIds.clear();
    this.fadingNodeIds.clear();
  }

  private scheduleCompletedNodeFade(nodeIds: string[]): void {
    if (nodeIds.length === 0) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const holdMs = reducedMotion ? 250 : PureNodeView.COMPLETING_HOLD_MS;
    const fadeMs = reducedMotion ? 0 : PureNodeView.COMPLETING_FADE_MS;

    for (const id of nodeIds) {
      const existing = this.completingTimers.get(id);
      if (existing) {
        if (existing.holdTimer !== null) window.clearTimeout(existing.holdTimer);
        if (existing.fadeTimer !== null) window.clearTimeout(existing.fadeTimer);
      }
      const entry: { holdTimer: number | null; fadeTimer: number | null } = {
        holdTimer: null,
        fadeTimer: null
      };
      this.completingTimers.set(id, entry);

      entry.holdTimer = window.setTimeout(() => {
        entry.holdTimer = null;
        if (!this.completingNodeIds.has(id)) return;
        this.fadingNodeIds.add(id);
        this.applyFadeClassToNodeElements(id);

        // Also fade any non-root ancestor containers whose children are now all done/fading
        let curId: string | null = id;
        while (curId) {
          const found = this.findNodeAndParent(curId);
          const parent = found?.parent;
          if (!parent || parent.id === found?.root.id) break;
          if (this.isNodeVisuallyFading(parent, false)) {
            this.applyFadeClassToNodeElements(parent.id);
          }
          curId = parent.id;
        }

        const finishHide = () => {
          entry.fadeTimer = null;
          this.completingTimers.delete(id);
          this.completingNodeIds.delete(id);
          this.fadingNodeIds.delete(id);
          if (this.selectedNodeIds.has(id)) {
            this.selectedNodeIds.delete(id);
            if (this.selectedNodeId === id) {
              this.selectedNodeId =
                this.selectedNodeIds.size > 0
                  ? Array.from(this.selectedNodeIds)[0]
                  : null;
            }
          }
          this.renderAll();
        };

        if (fadeMs <= 0) {
          finishHide();
        } else {
          entry.fadeTimer = window.setTimeout(finishHide, fadeMs);
        }
      }, holdMs);
    }
  }

  private syncAncestorTaskStates(
    startNodeId: string,
    markCompletingForFade = false
  ): {
    changes: Array<{ title: string; completed: boolean }>;
    newlyCompletedIds: string[];
  } {
    const changes: Array<{ title: string; completed: boolean }> = [];
    const newlyCompletedIds: string[] = [];
    let curId = startNodeId;
    while (true) {
      const found = this.findNodeAndParent(curId);
      const parent = found?.parent ?? null;
      if (!parent) break;
      if (parent.isTask) {
        const { total, done } = this.getDescendantTaskStats(parent);
        if (total > 0) {
          const allChildrenDone = done === total;
          if (Boolean(parent.taskChecked) !== allChildrenDone) {
            parent.taskChecked = allChildrenDone;
            changes.push({ title: parent.text, completed: allChildrenDone });
            if (allChildrenDone) {
              newlyCompletedIds.push(parent.id);
              if (markCompletingForFade) {
                this.cancelCompletingFade(parent.id);
                this.completingNodeIds.add(parent.id);
              }
            } else {
              this.cancelCompletingFade(parent.id);
            }
          }
        }
      }
      curId = parent.id;
    }
    return { changes, newlyCompletedIds };
  }

  private toggleTaskChecked(node: MindNode): void {
    const nextChecked = !node.taskChecked;
    const found = this.findNodeAndParent(node.id);
    const hideCompleted = this.isHideCompletedTasksForRoot(found?.root);

    if (nextChecked && hideCompleted) {
      this.cancelCompletingFade(node.id);
      this.completingNodeIds.add(node.id);
      let ancestorChanges: Array<{ title: string; completed: boolean }> = [];
      let ancestorCompletedIds: string[] = [];
      this.commitChange(() => {
        node.taskChecked = true;
        const synced = this.syncAncestorTaskStates(node.id, true);
        ancestorChanges = synced.changes;
        ancestorCompletedIds = synced.newlyCompletedIds;
      });
      this.notifyPureTasksCompletions([
        { title: node.text, completed: true },
        ...ancestorChanges
      ]);
      this.scheduleCompletedNodeFade([node.id, ...ancestorCompletedIds]);
    } else {
      this.cancelCompletingFade(node.id);
      let ancestorChanges: Array<{ title: string; completed: boolean }> = [];
      this.commitChange(() => {
        node.taskChecked = nextChecked;
        const synced = this.syncAncestorTaskStates(node.id, false);
        ancestorChanges = synced.changes;
      });
      this.notifyPureTasksCompletions([
        { title: node.text, completed: nextChecked },
        ...ancestorChanges
      ]);
    }
  }

  private getEffectiveOutlineColor(): string | undefined {
    if (this.doc?.outlineColor === "default") return undefined;
    return this.doc?.outlineColor || this.plugin.settings.outlineColor || undefined;
  }

  private getAutoContrastTextColor(hexColor: string): string {
    const rgb = this.parseHexRgb(hexColor);
    if (!rgb) return "#1e293b";
    const toLinear = (c: number) =>
      c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    const luminance =
      0.2126 * toLinear(rgb[0] / 255) +
      0.7152 * toLinear(rgb[1] / 255) +
      0.0722 * toLinear(rgb[2] / 255);
    return luminance < 0.36 ? "#ffffff" : "#1e293b";
  }

  private isNearWhiteHex(hexColor: string): boolean {
    const rgb = this.parseHexRgb(hexColor);
    if (!rgb) return false;
    return rgb[0] >= 242 && rgb[1] >= 242 && rgb[2] >= 242;
  }

  private mixHexColors(fgHex: string, bgHex: string, ratio: number): string {
    const fg = this.parseHexRgb(fgHex);
    const bg = this.parseHexRgb(bgHex);
    if (!fg || !bg) return bgHex;
    const r = Math.round(fg[0] * ratio + bg[0] * (1 - ratio));
    const g = Math.round(fg[1] * ratio + bg[1] * (1 - ratio));
    const b = Math.round(fg[2] * ratio + bg[2] * (1 - ratio));
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }

  private parseHexRgb(hexColor: string): [number, number, number] | null {
    const clean = hexColor.trim().replace(/^#/, "");
    const full =
      clean.length === 3
        ? clean
            .split("")
            .map((ch) => ch + ch)
            .join("")
        : clean;
    if (!/^[0-9a-f]{6}$/i.test(full)) return null;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16)
    ];
  }

  private scheduleSave(): void {
    this.isDirty = true;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, 350);
  }

  private async flushSave(): Promise<void> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.file || !this.isDirty) return;
    if (
      this.shouldAutoStandardizeCurrentFile() &&
      !this.editingNodeId &&
      !this.editingOutlineNodeId
    ) {
      const changed = standardizeDocument(this.doc, this.plugin.settings);
      if (changed > 0) {
        this.renderAll();
      }
    }
    this.isDirty = false;
    this.isSavingInternally = true;
    try {
      await this.save();
    } finally {
      window.setTimeout(() => {
        this.isSavingInternally = false;
      }, 150);
    }
  }

  private commitChange(mutator: () => void, reRenderAll = true): void {
    this.history.push(this.doc);
    mutator();
    assignMetaKeys(this.doc.roots);
    this.scheduleSave();
    if (reRenderAll) {
      this.renderAll();
    }
  }

  private findNodeAndParent(
    id: string
  ): { node: MindNode; parent: MindNode | null; root: MindNode } | null {
    for (const root of this.doc.roots) {
      if (root.id === id) return { node: root, parent: null, root };
      const stack: Array<{ parent: MindNode; node: MindNode }> = root.children.map((c) => ({
        parent: root,
        node: c
      }));
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (cur.node.id === id) return { node: cur.node, parent: cur.parent, root };
        for (const c of cur.node.children) {
          stack.push({ parent: cur.node, node: c });
        }
      }
    }
    return null;
  }

  private isDescendant(ancestorId: string, candidateId: string): boolean {
    const found = this.findNodeAndParent(ancestorId);
    if (!found) return false;
    const walk = (n: MindNode): boolean => {
      if (n.id === candidateId) return true;
      return n.children.some(walk);
    };
    return walk(found.node);
  }

  private getFocusedNodeIds(): Set<string> | null {
    return null;
  }

  private collapseSelectedNodes(): void {
    const targets = this.getSelectedNodes();
    const collapsible = targets.filter((n) => Boolean(this.findNodeAndParent(n.id)?.parent));
    if (collapsible.length === 0) return;
    const firstParent = this.findNodeAndParent(collapsible[0].id)?.parent;
    this.commitChange(() => {
      for (const n of collapsible) {
        n.hidden = true;
      }
      if (firstParent) {
        this.selectOnly(firstParent.id);
      }
    });
  }

  private focusSelectedNodes(): void {
    const targets = this.getSelectedNodes();
    const targetIds = new Set(targets.map((n) => n.id));
    const parents = new Set<MindNode>();
    for (const n of targets) {
      const found = this.findNodeAndParent(n.id);
      if (found?.parent) parents.add(found.parent);
    }
    if (parents.size === 0) return;
    this.commitChange(() => {
      for (const parent of parents) {
        parent.collapsed = false;
        for (const child of parent.children) {
          if (targetIds.has(child.id)) {
            child.hidden = undefined;
          } else {
            child.hidden = true;
          }
        }
      }
    });
  }

  private hasAnyFoldedNodes(): boolean {
    let found = false;
    const walk = (n: MindNode) => {
      if (n.collapsed || n.hidden) {
        found = true;
        return;
      }
      for (const c of n.children) walk(c);
    };
    for (const r of this.doc.roots) walk(r);
    return found;
  }

  private expandAllBranches(): void {
    this.commitChange(() => {
      this.expandedOverrideIds.clear();
      const walk = (n: MindNode) => {
        n.collapsed = undefined;
        n.hidden = undefined;
        for (const c of n.children) walk(c);
      };
      for (const r of this.doc.roots) walk(r);
    });
  }

  // ==================== RENDERING ====================

  private materializeMaxDepthIntoCollapsed(): void {
    const limit = this.doc.maxDepth ?? 0;
    if (limit <= 0) return;
    const walk = (n: MindNode, depth: number) => {
      if (n.children.length > 0 && depth + 1 >= limit && !this.expandedOverrideIds.has(n.id)) {
        n.collapsed = true;
      }
      for (const c of n.children) walk(c, depth + 1);
    };
    for (const r of this.doc.roots) walk(r, 0);
    this.doc.maxDepth = undefined;
    this.expandedOverrideIds.clear();
  }

  private toggleBranchFold(box: LayoutNodeBox): void {
    const effectivelyFolded = box.hiddenCount > 0;
    this.commitChange(() => {
      if (this.doc.maxDepth && this.doc.maxDepth > 0) {
        this.materializeMaxDepthIntoCollapsed();
      }
      if (effectivelyFolded) {
        box.node.collapsed = false;
        for (const c of box.node.children) {
          c.hidden = undefined;
        }
      } else {
        box.node.collapsed = true;
      }
    });
  }

  private resolveRootChildSide(
    child: MindNode,
    idx: number
  ): "left" | "right" {
    if (child.side === "left" || child.side === "right") return child.side;
    const childBox = this.boxMap.get(child.id);
    if (childBox && (childBox.side === "left" || childBox.side === "right")) {
      return childBox.side;
    }
    return idx % 2 === 0 ? "right" : "left";
  }

  private toggleRootSideFold(root: MindNode, targetSide: "left" | "right"): void {
    const hideCompleted = this.isHideCompletedTasksForRoot(root);
    const eligible = root.children.filter(
      (c) => !(hideCompleted && isNodeHiddenByCompletedFilter(c, false, this.completingNodeIds))
    );
    const sideAssignments = new Map<string, "left" | "right">();
    eligible.forEach((child, idx) => {
      sideAssignments.set(child.id, this.resolveRootChildSide(child, idx));
    });
    const sideChildren = eligible.filter((c) => sideAssignments.get(c.id) === targetSide);
    if (sideChildren.length === 0) return;
    const hasHiddenOnSide = sideChildren.some((c) => Boolean(c.hidden));

    this.commitChange(() => {
      // Pin implicit sides before hiding so remaining branches never jump across
      for (const child of eligible) {
        if (!child.side) {
          child.side = sideAssignments.get(child.id);
        }
      }
      if (hasHiddenOnSide) {
        for (const child of sideChildren) {
          child.hidden = undefined;
        }
      } else {
        for (const child of sideChildren) {
          child.hidden = true;
        }
      }
    });
  }

  private attachOutlineResizer(): void {
    const resizer = this.outlineResizerEl;
    resizer.addEventListener("pointerdown", (e) => {
      if ((e.pointerType !== "touch" && e.button !== 0) || !this.showOutline) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        resizer.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      const startX = e.clientX;
      const startW = this.outlineEl.getBoundingClientRect().width || this.plugin.settings.outlineWidth || 248;
      let latestW = Math.round(startW);
      let willCollapse = false;
      this.workspaceEl.addClass("is-resizing-outline");
      resizer.addClass("is-resizing");

      const onMove = (ev: PointerEvent) => {
        const rawW = Math.round(startW + (ev.clientX - startX));
        willCollapse = rawW < 110;
        this.outlineEl.toggleClass("is-collapsing", willCollapse);
        const clampedW = Math.max(160, Math.min(520, rawW));
        if (!willCollapse) {
          latestW = clampedW;
        }
        this.workspaceEl.setCssProps({ "--pn-outline-w": `${willCollapse ? Math.max(72, rawW) : clampedW}px` });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        this.workspaceEl.removeClass("is-resizing-outline");
        resizer.removeClass("is-resizing");
        this.outlineEl.removeClass("is-collapsing");
        if (willCollapse) {
          this.showOutline = false;
          this.plugin.settings.showOutlineByDefault = false;
          this.workspaceEl.setCssProps({ "--pn-outline-w": `${latestW}px` });
          void this.plugin.saveSettings();
          this.renderAll();
          return;
        }
        this.plugin.settings.outlineWidth = latestW;
        void this.plugin.saveSettings();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });

    resizer.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin.settings.outlineWidth = undefined;
      this.workspaceEl.style.removeProperty("--pn-outline-w");
      void this.plugin.saveSettings();
    });
  }

  public setImmersiveMode(enabled: boolean): void {
    const changed = this.immersiveMode !== enabled;
    this.immersiveMode = enabled;
    document.body.toggleClass("pn-immersive-mode", enabled);
    if (this.rootEl) {
      this.rootEl.toggleClass("is-immersive", enabled);
    }
    if (changed) {
      setNativeStatusBarHidden(enabled);
    }
  }

  public toggleImmersiveMode(): void {
    this.setImmersiveMode(!this.immersiveMode);
    this.renderViewPopover();
    this.renderFloatingActions();
  }

  private renderAll(): void {
    if (!this.rootEl) return;
    this.hideTooltip();
    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    this.stageEl.style.backgroundColor = this.doc.backgroundColor || theme.canvasBg;
    this.stageEl.style.setProperty("--pn-dot-color", theme.canvasDot);
    const mapFontStack = resolveMapFontStack(this.doc.fontFamily);
    if (mapFontStack) {
      this.stageEl.setCssProps({ "--pn-map-font": mapFontStack });
    } else {
      this.stageEl.style.removeProperty("--pn-map-font");
    }
    this.stageEl.toggleClass("pn-no-dots", !this.isShowBackgroundDots());
    this.stageEl.toggleClass("pn-hide-counts", !this.isShowBranchCounts());
    this.stageEl.toggleClass("is-select-mode", this.selectMode);
    const shadowLevel: MapShadowLevel =
      this.doc.shadowLevel ?? (this.doc.flatStyle ? "off" : "soft");
    this.rootEl.toggleClass("is-flat-nodes", shadowLevel === "off");
    this.rootEl.toggleClass("is-raised-shadow", shadowLevel === "raised");
    this.rootEl.toggleClass("is-canvas-dark", this.isDarkMode());
    this.rootEl.toggleClass("is-canvas-light", !this.isDarkMode());
    this.rootEl.toggleClass("has-outline-open", this.showOutline);
    this.rootEl.toggleClass("is-immersive", this.immersiveMode);
    if (this.plugin.settings.outlineWidth) {
      this.workspaceEl.setCssProps({ "--pn-outline-w": `${this.plugin.settings.outlineWidth}px` });
    }

    this.outlineEl.toggleClass("is-collapsed", !this.showOutline);
    this.outlineEl.toggleClass("pn-hide-guides", !this.isShowOutlineGuides());
    this.outlineResizerEl.toggleClass("is-collapsed", !this.showOutline);
    const customOutlineBg = this.getEffectiveOutlineColor();
    if (customOutlineBg) {
      this.rootEl.style.setProperty("--pn-outline-bg", customOutlineBg);
      const isDarkOutline = this.getAutoContrastTextColor(customOutlineBg) === "#ffffff";
      this.outlineEl.toggleClass("is-outline-dark", isDarkOutline);
      this.outlineEl.toggleClass("is-outline-light", !isDarkOutline);
    } else {
      this.rootEl.style.removeProperty("--pn-outline-bg");
      this.outlineEl.removeClass("is-outline-dark");
      this.outlineEl.removeClass("is-outline-light");
    }

    const layoutRes = computeLayout(
      this.doc,
      theme,
      this.expandedOverrideIds,
      this.isHideCompletedTasks(),
      this.isShowBranchCounts(),
      undefined,
      this.completingNodeIds
    );
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;
    this.rootEl.toggleClass("is-large-map", this.boxes.length > 80);

    this.renderFloatingActions();
    this.renderViewPopover();
    this.renderConnectBanner();
    this.renderCanvas(theme);
    this.renderTouchBar();
    this.renderAiBar();
    this.updatePopoverZoomText();
    if (this.showOutline) {
      this.renderOutline();
    }
    this.updateTransform();
  }

  private renderFloatingActions(): void {
    this.floatingActionsEl.empty();

    if (this.selectMode) {
      const exitSelectBtn = this.floatingActionsEl.createEl("button", {
        cls: "pn-floating-mode-pill",
        text: "Done",
        attr: { type: "button" }
      });
      this.attachTooltip(exitSelectBtn, "Exit box select mode");
      exitSelectBtn.onclick = (e) => {
        e.stopPropagation();
        this.selectMode = false;
        this.stageEl.removeClass("is-select-mode");
        this.renderFloatingActions();
        if (this.viewPopoverOpen) this.renderViewPopover();
      };
    }

    const viewBtn = this.floatingActionsEl.createEl("button", {
      cls: `pn-header-icon-btn pn-view-toggle-btn ${this.viewPopoverOpen ? "is-active" : ""}`,
      attr: { type: "button", "aria-label": "Map & node menu" }
    });
    this.attachTooltip(viewBtn, "Map & node menu");
    setIcon(viewBtn, "menu");
    viewBtn.onclick = (e) => {
      e.stopPropagation();
      this.viewPopoverOpen = !this.viewPopoverOpen;
      this.renderViewPopover();
      this.renderFloatingActions();
    };
  }

  private openAddMenu(anchorEl: HTMLElement): void {
    const rect = anchorEl.getBoundingClientRect();
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("New Mind Map")
        .setIcon("file-plus")
        .onClick(() => {
          void (async () => {
            this.viewPopoverOpen = false;
            this.renderViewPopover();
            this.renderFloatingActions();
            await this.flushSave();
            await this.plugin.createNewMindMap();
          })();
        })
    );
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Add Child Node")
        .setIcon("plus")
        .onClick(() => this.addChildToSelected())
    );
    menu.addItem((item) =>
      item
        .setTitle("Add Sibling Node")
        .setIcon("corner-down-right")
        .onClick(() => this.addSiblingToSelected())
    );
    menu.addItem((item) =>
      item
        .setTitle("New Floating Root")
        .setIcon("plus-circle")
        .onClick(() => this.addNewRootAt())
    );
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle(this.connectSourceId ? "Cancel Connection" : "Connect Nodes…")
        .setIcon("spline")
        .onClick(() => {
          if (this.connectSourceId) {
            this.connectSourceId = null;
          } else if (this.selectedNodeId) {
            this.connectSourceId = this.selectedNodeId;
          } else {
            new Notice("Select a node first to start a connection.", 0);
          }
          this.renderAll();
        })
    );
    this.showMenuAt(menu, rect.left, rect.bottom + 6);
  }

  private showMenuAt(menu: Menu, x: number, y: number): void {
    this.clearLongPress();
    this.activeTouchPointers.clear();
    this.pinchState = null;
    const now = Date.now();
    // Prevent iPadOS double-fire (long-press timer + native contextmenu)
    if (this.activeMenu && now - this.lastMenuOpenTime < 650) {
      return;
    }
    if (this.activeMenu) {
      this.activeMenu.hide();
      this.activeMenu = null;
    }
    // Remove any lingering Obsidian menu DOM nodes before opening a fresh one
    document.querySelectorAll("body > .menu").forEach((el) => el.remove());

    this.activeMenu = menu;
    this.lastMenuOpenTime = now;
    menu.onHide(() => {
      if (this.activeMenu === menu) {
        this.activeMenu = null;
      }
    });

    const margin = 16;
    const estW = 240;
    const estH = 380;
    const isMobile = document.body.classList.contains("is-mobile");

    let safeX: number;
    let safeY: number;
    let minTop = margin;
    let maxBottom = window.innerHeight - margin;

    if (isMobile) {
      const topBarRect = this.floatingActionsEl?.getBoundingClientRect();
      if (topBarRect && topBarRect.bottom > 0) {
        minTop = Math.max(margin, topBarRect.bottom + 10);
      }
      safeX = Math.max(margin, window.innerWidth - estW - margin);
      safeY = minTop;
    } else {
      safeX = Math.max(margin, Math.min(x, window.innerWidth - estW - margin));
      safeY = Math.max(margin, Math.min(y, window.innerHeight - estH - margin));
    }

    menu.showAtPosition({ x: safeX, y: safeY });

    // Clamp actual rendered menu inside the viewport (and keep right-docked on iPad)
    window.requestAnimationFrame(() => {
      const dom = (menu as unknown as { dom?: HTMLElement }).dom;
      if (!dom) return;
      const rect = dom.getBoundingClientRect();
      const availH = Math.max(160, maxBottom - minTop);
      let left = isMobile
        ? Math.max(margin, window.innerWidth - rect.width - margin)
        : rect.left;
      let top = isMobile ? minTop : rect.top;

      if (left + rect.width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - rect.width - margin);
      }
      if (top + rect.height > maxBottom) {
        top = Math.max(minTop, maxBottom - rect.height);
      }
      if (left !== rect.left || top !== rect.top) {
        dom.setCssStyles({ left: `${left}px`, top: `${top}px` });
      }
      if (rect.height > availH) {
        dom.setCssStyles({ maxHeight: `${availH}px`, overflowY: "auto" });
      }
    });
  }

  private renderViewPopover(): void {
    if (!this.viewPopoverOpen) {
      this.layoutDropdownOpen = false;
      this.viewPopoverEl.addClass("pn-hidden");
      return;
    }
    this.viewPopoverEl.removeClass("pn-hidden");
    this.viewPopoverEl.empty();

    const selectedCount = this.getSelectedNodes().length;
    const tabBar = this.viewPopoverEl.createDiv({ cls: "pn-pop-tabs" });
    const mapTab = tabBar.createEl("button", {
      cls: `pn-pop-tab ${this.viewPopoverTab === "map" ? "is-active" : ""}`,
      text: "Map"
    });
    mapTab.onclick = () => {
      this.viewPopoverTab = "map";
      this.renderViewPopover();
    };
    const nodeTab = tabBar.createEl("button", {
      cls: `pn-pop-tab ${this.viewPopoverTab === "node" ? "is-active" : ""}`,
      text: selectedCount > 1 ? `Nodes (${selectedCount})` : "Node Style"
    });
    nodeTab.onclick = () => {
      this.layoutDropdownOpen = false;
      this.viewPopoverTab = "node";
      this.renderViewPopover();
    };

    if (this.viewPopoverTab === "node") {
      this.renderNodeSettingsInto(this.viewPopoverEl);
      return;
    }

    const layoutGroups: Array<{
      title: string;
      items: Array<[LayoutMode, string]>;
    }> = [
      {
        title: "Mind maps",
        items: [
          ["mindmap", "Map"],
          ["right", "Right"],
          ["left", "Left"],
          ["radial", "Radial"],
          ["line", "Line"],
          ["logic", "Logic"]
        ]
      },
      {
        title: "Diagrams",
        items: [
          ["vertical", "Tree"],
          ["orgchart", "Org Chart"],
          ["flowchart", "Flowchart"],
          ["timeline", "Timeline"],
          ["fishbone", "Fishbone"],
          ["columns", "Columns"]
        ]
      }
    ];
    const layoutLabelMap = new Map<LayoutMode, string>();
    for (const grp of layoutGroups) {
      for (const [val, label] of grp.items) {
        layoutLabelMap.set(val, label);
      }
    }

    const layoutRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row pn-layout-row" });
    layoutRow.createSpan({ cls: "pn-pop-label", text: "Layout" });
    const layoutBtn = layoutRow.createEl("button", {
      cls: `pn-layout-dropdown-btn ${this.layoutDropdownOpen ? "is-open" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": this.layoutDropdownOpen ? "true" : "false",
        title: "Choose mind map or diagram layout"
      }
    });
    const layoutBtnMain = layoutBtn.createSpan({ cls: "pn-layout-btn-main" });
    const curIconWrap = layoutBtnMain.createSpan({ cls: "pn-layout-btn-ico" });
    appendLayoutIconSvg(curIconWrap, this.doc.layout);
    layoutBtnMain.createSpan({
      cls: "pn-layout-btn-lbl",
      text: layoutLabelMap.get(this.doc.layout) ?? "Map"
    });
    const chevWrap = layoutBtn.createSpan({ cls: "pn-layout-btn-chev" });
    setIcon(chevWrap, "chevron-down");
    layoutBtn.onclick = (e) => {
      e.stopPropagation();
      this.layoutDropdownOpen = !this.layoutDropdownOpen;
      if (this.layoutDropdownOpen) {
        this.themeDropdownOpen = false;
        this.fontDropdownOpen = false;
      }
      this.renderViewPopover();
    };

    if (this.layoutDropdownOpen) {
      const pickerPanel = this.viewPopoverEl.createDiv({ cls: "pn-layout-picker-panel" });
      for (const grp of layoutGroups) {
        pickerPanel.createDiv({ cls: "pn-layout-group-title", text: grp.title });
        const layoutGrid = pickerPanel.createDiv({ cls: "pn-layout-grid" });
        for (const [val, label] of grp.items) {
          const tile = layoutGrid.createEl("button", {
            cls: `pn-layout-tile ${this.doc.layout === val ? "is-active" : ""}`,
            attr: { type: "button", title: label }
          });
          const ico = tile.createSpan({ cls: "pn-layout-ico" });
          appendLayoutIconSvg(ico, val);
          tile.createSpan({ cls: "pn-layout-lbl", text: label });
          tile.onclick = (e) => {
            e.stopPropagation();
            this.layoutDropdownOpen = false;
            this.commitChange(() => {
              this.doc.layout = val;
            });
            this.zoomToFit();
          };
        }
      }
    }

    // Depth inline segmented bar (1 .. N-1, All) — one-tap on desktop & iPad
    const docMaxLevel = getDocumentMaxDepth(this.doc.roots);
    if (docMaxLevel > 1) {
      const depthRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
      depthRow.createSpan({ cls: "pn-pop-label", text: "Depth" });
      const seg = depthRow.createDiv({ cls: "pn-depth-seg" });
      const inferCurrentDepth = (): number | null => {
        if (this.doc.maxDepth && this.doc.maxDepth > 0 && this.doc.maxDepth < docMaxLevel) {
          return this.doc.maxDepth;
        }
        const hasAnyCollapsed = (n: MindNode): boolean =>
          Boolean(n.collapsed || n.hidden) || n.children.some(hasAnyCollapsed);
        if (!this.doc.roots.some(hasAnyCollapsed)) return 0;

        for (let lvl = 1; lvl <= Math.min(docMaxLevel - 1, 5); lvl++) {
          let matches = true;
          const check = (n: MindNode, depth: number) => {
            if (!matches) return;
            if (n.hidden) {
              if (depth + 1 < lvl) matches = false;
              return;
            }
            if (n.children.length > 0) {
              const shouldCollapse = depth + 1 >= lvl;
              if (shouldCollapse && !n.collapsed) {
                matches = false;
                return;
              }
              if (!shouldCollapse && n.collapsed) {
                matches = false;
                return;
              }
              if (!shouldCollapse) {
                for (const c of n.children) check(c, depth + 1);
              }
            }
          };
          for (const r of this.doc.roots) check(r, 0);
          if (matches) return lvl;
        }
        return null;
      };
      const currentVal = inferCurrentDepth();
      const maxSteps = Math.min(docMaxLevel - 1, 5);
      const choices: Array<{ val: number; label: string }> = [];
      for (let lvl = 1; lvl <= maxSteps; lvl++) {
        choices.push({ val: lvl, label: String(lvl) });
      }
      choices.push({ val: 0, label: "All" });

      for (const ch of choices) {
        const btn = seg.createEl("button", {
          cls: `pn-depth-btn ${currentVal === ch.val ? "is-active" : ""}`,
          text: ch.label,
          attr: {
            type: "button",
            title: ch.val === 0 ? `Show all ${docMaxLevel} levels` : `Show up to level ${ch.val}`
          }
        });
        btn.onclick = () => {
          this.expandedOverrideIds.clear();
          this.commitChange(() => {
            this.doc.maxDepth = undefined;
            const applyDepth = (n: MindNode, depth: number) => {
              n.hidden = undefined;
              if (ch.val === 0) {
                n.collapsed = undefined;
              } else if (n.children.length > 0) {
                n.collapsed = depth + 1 >= ch.val ? true : undefined;
              }
              for (const c of n.children) applyDepth(c, depth + 1);
            };
            for (const r of this.doc.roots) applyDepth(r, 0);
          });
          this.renderViewPopover();
          this.zoomToFit();
        };
      }
    }

    // Compact Zoom stepper (− | 100% | +)
    const zoomRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    zoomRow.createSpan({ cls: "pn-pop-label", text: "Zoom" });
    const zoomSeg = zoomRow.createDiv({ cls: "pn-depth-seg pn-pop-zoom-seg" });
    const zOutBtn = zoomSeg.createEl("button", {
      cls: "pn-depth-btn",
      attr: { type: "button", title: "Zoom Out" }
    });
    setIcon(zOutBtn, "minus");
    zOutBtn.onclick = () => this.setZoom(this.zoom * 0.85);

    const zPctBtn = zoomSeg.createEl("button", {
      cls: "pn-depth-btn pn-pop-zoom-pct",
      text: `${Math.round(this.zoom * 100)}%`,
      attr: { type: "button", title: "Reset zoom to 100%" }
    });
    zPctBtn.onclick = () => this.setZoom(1);

    const zInBtn = zoomSeg.createEl("button", {
      cls: "pn-depth-btn",
      attr: { type: "button", title: "Zoom In" }
    });
    setIcon(zInBtn, "plus");
    zInBtn.onclick = () => this.setZoom(this.zoom * 1.18);

    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const hasCustomColors = (() => {
      const check = (n: MindNode): boolean =>
        Boolean(n.style.branchColor || n.style.fillColor || n.style.borderColor || n.style.textColor) ||
        n.children.some(check);
      return this.doc.roots.some(check);
    })();

    const themeRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    themeRow.createSpan({ cls: "pn-pop-label", text: "Theme" });
    const themeCtrls = themeRow.createDiv({ cls: "pn-color-row-ctrl" });
    if (hasCustomColors) {
      const resetColorsBtn = themeCtrls.createEl("button", {
        cls: "pn-link-btn",
        text: "Reset",
        attr: {
          type: "button",
          title: "Clear manual color overrides so the active theme re-colors all nodes (keeps Soft/Solid fills, shapes, and halos)"
        }
      });
      resetColorsBtn.onclick = () => {
        this.commitChange(() => {
          const clearColors = (n: MindNode) => {
            n.style.branchColor = undefined;
            n.style.fillColor = undefined;
            n.style.borderColor = undefined;
            n.style.textColor = undefined;
            for (const c of n.children) clearColors(c);
          };
          for (const r of this.doc.roots) clearColors(r);
        });
      };
    }
    const curThemeDef = THEMES[this.doc.theme] ?? THEMES.classic;
    const curThemeVariant = this.isDarkMode() ? curThemeDef.dark : curThemeDef.light;
    const themeTrigger = themeCtrls.createEl("button", {
      cls: `pn-layout-dropdown-btn ${this.themeDropdownOpen ? "is-open" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": this.themeDropdownOpen ? "true" : "false",
        title: "Choose map color theme"
      }
    });
    const themeBtnMain = themeTrigger.createSpan({ cls: "pn-layout-btn-main" });
    const themeDots = themeBtnMain.createSpan({ cls: "pn-theme-dots" });
    for (const c of curThemeVariant.branchPalette.slice(0, 3)) {
      const d = themeDots.createSpan({ cls: "pn-theme-dot" });
      d.setCssStyles({ backgroundColor: c });
    }
    themeBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: curThemeDef.name });
    const themeChev = themeTrigger.createSpan({ cls: "pn-layout-btn-chev" });
    setIcon(themeChev, "chevron-down");
    themeTrigger.onclick = (e) => {
      e.stopPropagation();
      this.themeDropdownOpen = !this.themeDropdownOpen;
      if (this.themeDropdownOpen) {
        this.layoutDropdownOpen = false;
        this.fontDropdownOpen = false;
      }
      this.renderViewPopover();
    };

    if (this.themeDropdownOpen) {
      const themePanel = this.viewPopoverEl.createDiv({
        cls: "pn-layout-picker-panel pn-choice-list"
      });
      for (const t of Object.values(THEMES)) {
        const tv = this.isDarkMode() ? t.dark : t.light;
        const item = themePanel.createEl("button", {
          cls: `pn-choice-item ${this.doc.theme === t.id ? "is-active" : ""}`,
          attr: { type: "button" }
        });
        const dots = item.createSpan({ cls: "pn-theme-dots" });
        for (const c of tv.branchPalette.slice(0, 3)) {
          const d = dots.createSpan({ cls: "pn-theme-dot" });
          d.setCssStyles({ backgroundColor: c });
        }
        item.createSpan({ cls: "pn-choice-lbl", text: t.name });
        item.onclick = (e) => {
          e.stopPropagation();
          this.themeDropdownOpen = false;
          this.commitChange(() => {
            this.doc.theme = t.id;
          });
        };
      }
    }

    // Per-map Font selector (matches Layout & Theme dropdown pills)
    const activeFontId: MapFontId = this.doc.fontFamily ?? "default";
    const activeFontDef = MAP_FONTS.find((f) => f.id === activeFontId) ?? MAP_FONTS[0];
    const fontRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    fontRow.createSpan({ cls: "pn-pop-label", text: "Font" });
    const fontTrigger = fontRow.createEl("button", {
      cls: `pn-layout-dropdown-btn ${this.fontDropdownOpen ? "is-open" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": this.fontDropdownOpen ? "true" : "false",
        title: "Choose map font"
      }
    });
    const fontBtnMain = fontTrigger.createSpan({ cls: "pn-layout-btn-main" });
    const fontGlyph = fontBtnMain.createSpan({ cls: "pn-font-glyph", text: "Aa" });
    if (activeFontDef.stack) {
      fontGlyph.setCssStyles({ fontFamily: activeFontDef.stack });
    }
    fontBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: activeFontDef.label });
    const fontChev = fontTrigger.createSpan({ cls: "pn-layout-btn-chev" });
    setIcon(fontChev, "chevron-down");
    fontTrigger.onclick = (e) => {
      e.stopPropagation();
      this.fontDropdownOpen = !this.fontDropdownOpen;
      if (this.fontDropdownOpen) {
        this.layoutDropdownOpen = false;
        this.themeDropdownOpen = false;
      }
      this.renderViewPopover();
    };

    if (this.fontDropdownOpen) {
      const fontPanel = this.viewPopoverEl.createDiv({
        cls: "pn-layout-picker-panel pn-choice-list"
      });
      for (const f of MAP_FONTS) {
        const item = fontPanel.createEl("button", {
          cls: `pn-choice-item ${activeFontId === f.id ? "is-active" : ""}`,
          attr: { type: "button" }
        });
        const glyph = item.createSpan({ cls: "pn-font-glyph", text: "Aa" });
        const lbl = item.createSpan({ cls: "pn-choice-lbl", text: f.label });
        if (f.stack) {
          glyph.setCssStyles({ fontFamily: f.stack });
          lbl.setCssStyles({ fontFamily: f.stack });
        }
        item.onclick = (e) => {
          e.stopPropagation();
          this.fontDropdownOpen = false;
          this.commitChange(() => {
            this.doc.fontFamily = f.id;
          });
        };
      }
    }

    // Canvas Appearance override (Auto | Light | Dark)
    const schemeRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    schemeRow.createSpan({ cls: "pn-pop-label", text: "Appearance" });
    const schemeSeg = schemeRow.createDiv({ cls: "pn-depth-seg" });
    const curScheme: MapColorScheme = this.doc.colorScheme ?? "auto";
    for (const [val, label] of [
      ["auto", "Auto"],
      ["light", "Light"],
      ["dark", "Dark"]
    ] as Array<[MapColorScheme, string]>) {
      const b = schemeSeg.createEl("button", {
        cls: `pn-depth-btn ${curScheme === val ? "is-active" : ""}`,
        text: label,
        attr: { type: "button" }
      });
      b.onclick = () => {
        this.commitChange(() => {
          this.doc.colorScheme = val === "auto" ? undefined : val;
          this.doc.backgroundColor = undefined;
        });
      };
    }

    // Compact Footer Bar with Actions + Gear Toggle for Advanced Drawer
    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const footerBar = this.viewPopoverEl.createDiv({ cls: "pn-pop-footer-bar" });
    const actionRow = footerBar.createDiv({ cls: "pn-pop-action-row pn-pop-footer-actions" });

    const addBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${this.connectSourceId ? "is-active" : ""}`,
      attr: { type: "button", "aria-label": "Add node or connection" }
    });
    this.attachTooltip(addBtn, "Add node or connection");
    const addIco = addBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(addIco, "plus-circle");
    addBtn.onclick = (e) => {
      e.stopPropagation();
      this.openAddMenu(addBtn);
    };

    const selectBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${this.selectMode ? "is-active" : ""}`,
      attr: { type: "button", "aria-label": "Box select" }
    });
    this.attachTooltip(selectBtn, { title: "Box select", subtitle: "or Shift + Drag" });
    const selIco = selectBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(selIco, "box-select");
    selectBtn.onclick = () => {
      this.selectMode = !this.selectMode;
      this.stageEl.toggleClass("is-select-mode", this.selectMode);
      if (this.selectMode) {
        this.viewPopoverOpen = false;
        this.renderViewPopover();
      } else {
        this.renderViewPopover();
      }
      this.renderFloatingActions();
    };

    const outlineBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${this.showOutline ? "is-active" : ""}`,
      attr: {
        type: "button",
        "aria-label": this.showOutline ? "Hide Outline sidebar" : "Show Outline sidebar"
      }
    });
    this.attachTooltip(outlineBtn, {
      title: this.showOutline ? "Hide Outline" : "Show Outline",
      subtitle: "Or drag seam left to close"
    });
    const outlineIco = outlineBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(outlineIco, "panel-left");
    outlineBtn.onclick = () => {
      this.showOutline = !this.showOutline;
      this.plugin.settings.showOutlineByDefault = this.showOutline;
      void this.plugin.saveSettings();
      this.renderAll();
    };

    const focusBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${this.immersiveMode ? "is-active" : ""}`,
      attr: {
        type: "button",
        "aria-label": this.immersiveMode ? "Exit focus mode" : "Focus mode"
      }
    });
    this.attachTooltip(focusBtn, {
      title: this.immersiveMode ? "Exit focus mode" : "Focus mode",
      subtitle: "Hide tab bar & chrome"
    });
    const focusIco = focusBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(focusIco, this.immersiveMode ? "minimize" : "maximize");
    focusBtn.onclick = () => {
      this.viewPopoverOpen = false;
      this.toggleImmersiveMode();
    };

    const fitBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { type: "button", "aria-label": "Zoom to fit" }
    });
    this.attachTooltip(fitBtn, { title: "Zoom to fit", subtitle: "0" });
    const fitIco = fitBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(fitIco, "maximize-2");
    fitBtn.onclick = () => {
      this.viewPopoverOpen = false;
      this.renderViewPopover();
      this.renderFloatingActions();
      this.zoomToFit();
    };

    const reorgBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { type: "button", "aria-label": "Tidy layout" }
    });
    this.attachTooltip(reorgBtn, {
      title: "Tidy layout",
      subtitle: "Rebalance & reset offsets"
    });
    const reorgIco = reorgBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(reorgIco, "layout-grid");
    reorgBtn.onclick = () => {
      this.viewPopoverOpen = false;
      this.reorganizeAll();
    };

    if (isDesktopAiAvailable()) {
      const aiBtn = actionRow.createEl("button", {
        cls: `pn-pop-action-btn ${this.aiBarOpen || Boolean(this.aiRunning) ? "is-active" : ""}`,
        attr: { type: "button", "aria-label": "Pure Node AI" }
      });
      this.attachTooltip(aiBtn, "Pure Node AI");
      const aiIco = aiBtn.createSpan({ cls: "pn-pop-act-ico" });
      setIcon(aiIco, "sparkles");
      aiBtn.onclick = () => {
        if (this.aiRunning) return;
        const currentlyVisible =
          this.aiBarOpen || (this.isMapBlankForKickstart() && !this.aiBarDismissed);
        this.viewPopoverOpen = false;
        if (currentlyVisible) {
          this.aiBarOpen = false;
          this.aiBarDismissed = true;
          this.renderAiBar();
        } else {
          this.openAiBar(true);
        }
        this.renderViewPopover();
        this.renderFloatingActions();
      };
    }

    const mapGearBtn = footerBar.createEl("button", {
      cls: `pn-pop-gear-btn ${this.mapAdvancedOpen ? "is-active" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": String(this.mapAdvancedOpen)
      }
    });
    this.attachTooltip(mapGearBtn, "Advanced map settings");
    setIcon(mapGearBtn, "more-horizontal");
    mapGearBtn.onclick = (e) => {
      e.stopPropagation();
      this.mapAdvancedOpen = !this.mapAdvancedOpen;
      this.renderViewPopover();
    };

    // Slide-out Advanced Map Drawer
    if (this.mapAdvancedOpen) {
      const drawer = this.viewPopoverEl.createDiv({ cls: "pn-pop-advanced-drawer" });

      const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
      const bgRow = drawer.createDiv({ cls: "pn-pop-row" });
      bgRow.createSpan({ cls: "pn-pop-label", text: "Canvas Color" });
      const bgControls = bgRow.createDiv({ cls: "pn-color-row-ctrl" });
      if (this.doc.backgroundColor) {
        const bgReset = bgControls.createEl("button", {
          cls: "pn-link-btn",
          text: "Reset",
          attr: { type: "button", title: "Reset to theme default" }
        });
        bgReset.onclick = () => {
          this.commitChange(() => {
            this.doc.backgroundColor = undefined;
          });
          this.renderViewPopover();
        };
      }
      const bgDot = bgControls.createEl("label", {
        cls: "pn-color-dot-btn",
        attr: { title: "Pick canvas background color" }
      });
      bgDot.setCssStyles({ backgroundColor: this.doc.backgroundColor || activeTheme.canvasBg });
      const customPicker = bgDot.createEl("input", {
        cls: "pn-color-overlay-input",
        attr: {
          type: "color",
          "aria-label": "Pick canvas background color"
        }
      });
      customPicker.value = /^#[0-9a-f]{6}$/i.test(this.doc.backgroundColor || activeTheme.canvasBg)
        ? this.doc.backgroundColor || activeTheme.canvasBg
        : "#ffffff";
      customPicker.oninput = () => {
        bgDot.setCssStyles({ backgroundColor: customPicker.value });
        this.doc.backgroundColor = customPicker.value;
        const nextDark = this.isDarkMode();
        const nextTheme = getThemeVariant(this.doc.theme, nextDark);
        this.stageEl.setCssStyles({ backgroundColor: customPicker.value });
        this.stageEl.setCssProps({ "--pn-dot-color": nextTheme.canvasDot });
        this.rootEl.toggleClass("is-canvas-dark", nextDark);
        this.rootEl.toggleClass("is-canvas-light", !nextDark);
        this.renderCanvas(nextTheme);
      };
      customPicker.onchange = () => {
        this.commitChange(() => {
          this.doc.backgroundColor = customPicker.value;
        });
        this.renderViewPopover();
      };

      const outlineBgRow = drawer.createDiv({ cls: "pn-pop-row" });
      outlineBgRow.createSpan({ cls: "pn-pop-label", text: "Outline Color" });
      const outlineBgControls = outlineBgRow.createDiv({ cls: "pn-color-row-ctrl" });
      const effectiveOutlineColor = this.getEffectiveOutlineColor();
      if (effectiveOutlineColor || this.doc.outlineColor) {
        const outlineReset = outlineBgControls.createEl("button", {
          cls: "pn-link-btn",
          text: "Reset",
          attr: { type: "button", title: "Reset Outline sidebar to theme default" }
        });
        outlineReset.onclick = () => {
          this.commitChange(() => {
            if (this.plugin.settings.outlineColor && this.doc.outlineColor !== "default") {
              this.doc.outlineColor = "default";
            } else {
              this.doc.outlineColor = undefined;
            }
          });
          this.renderViewPopover();
        };
      }
      const outlineDot = outlineBgControls.createEl("label", {
        cls: "pn-color-dot-btn",
        attr: { title: "Pick Outline sidebar color" }
      });
      const defaultOutlineHex = document.body.classList.contains("theme-dark")
        ? "#1e1e1e"
        : "#f5f5f5";
      outlineDot.setCssStyles({
        backgroundColor: effectiveOutlineColor || defaultOutlineHex
      });
      const outlinePicker = outlineDot.createEl("input", {
        cls: "pn-color-overlay-input",
        attr: {
          type: "color",
          "aria-label": "Pick Outline sidebar color"
        }
      });
      const outlineSeed = effectiveOutlineColor || defaultOutlineHex;
      outlinePicker.value = /^#[0-9a-f]{6}$/i.test(outlineSeed) ? outlineSeed : "#f5f5f5";
      outlinePicker.oninput = () => {
        outlineDot.setCssStyles({ backgroundColor: outlinePicker.value });
        this.rootEl.setCssProps({ "--pn-outline-bg": outlinePicker.value });
        const isDarkOutline = this.getAutoContrastTextColor(outlinePicker.value) === "#ffffff";
        this.outlineEl.toggleClass("is-outline-dark", isDarkOutline);
        this.outlineEl.toggleClass("is-outline-light", !isDarkOutline);
      };
      outlinePicker.onchange = () => {
        this.commitChange(() => {
          this.doc.outlineColor = outlinePicker.value;
        });
        this.renderViewPopover();
      };

      drawer.createDiv({ cls: "pn-pop-divider" });

      const displayGrid = drawer.createDiv({ cls: "pn-toggle-grid" });
      const addDisplayPill = (
        iconName: string,
        label: string,
        title: string,
        checked: boolean,
        onToggle: () => void
      ) => {
        const btn = displayGrid.createEl("button", {
          cls: `pn-toggle-pill ${checked ? "is-active" : ""}`,
          attr: { type: "button", "aria-pressed": String(checked) }
        });
        this.attachTooltip(btn, title);
        const ico = btn.createSpan({ cls: "pn-toggle-pill-ico" });
        setIcon(ico, iconName);
        btn.createSpan({ text: label });
        btn.onclick = onToggle;
      };

      addDisplayPill(
        "grip",
        "Dots",
        "Show subtle canvas dot grid",
        this.isShowBackgroundDots(),
        () => {
          const next = !this.isShowBackgroundDots();
          this.commitChange(() => {
            this.doc.showBackgroundDots = next;
          });
          this.renderViewPopover();
        }
      );

      addDisplayPill(
        "hash",
        "Counts",
        "Show hidden child count badges on collapsed nodes",
        this.isShowBranchCounts(),
        () => {
          const next = !this.isShowBranchCounts();
          this.commitChange(() => {
            this.doc.showBranchCounts = next;
          });
          this.renderViewPopover();
        }
      );

      addDisplayPill(
        "align-left",
        "Guides",
        "Show vertical indentation lines in the Outline sidebar",
        this.isShowOutlineGuides(),
        () => {
          const next = !this.isShowOutlineGuides();
          this.commitChange(() => {
            this.doc.showOutlineGuides = next;
          });
          this.renderViewPopover();
        }
      );

      addDisplayPill(
        "check-circle-2",
        "Hide Done",
        "Hide checked tasks and branches where all tasks are complete",
        this.isHideCompletedTasks(),
        () => {
          const next = !this.isHideCompletedTasks();
          this.commitChange(() => {
            this.doc.hideCompletedTasks = next;
            for (const r of this.doc.roots) {
              r.hideCompletedTasks = undefined;
            }
          });
          this.renderViewPopover();
        }
      );

      const shadowRow = drawer.createDiv({ cls: "pn-pop-row" });
      shadowRow.createSpan({ cls: "pn-pop-label", text: "Shadow" });
      const shadowSeg = shadowRow.createDiv({ cls: "pn-depth-seg" });
      const curShadow: MapShadowLevel =
        this.doc.shadowLevel ?? (this.doc.flatStyle ? "off" : "soft");
      const shadowChoices: Array<[MapShadowLevel, string]> = [
        ["off", "Off"],
        ["soft", "Soft"],
        ["raised", "Raised"]
      ];
      for (const [val, label] of shadowChoices) {
        const b = shadowSeg.createEl("button", {
          cls: `pn-depth-btn ${curShadow === val ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" }
        });
        b.onclick = () => {
          this.commitChange(() => {
            this.doc.shadowLevel = val;
            this.doc.flatStyle = undefined;
          });
          this.renderViewPopover();
        };
      }

      const mapBorderRow = drawer.createDiv({ cls: "pn-pop-row" });
      mapBorderRow.createSpan({ cls: "pn-pop-label", text: "Border" });
      const mapBorderSeg = mapBorderRow.createDiv({ cls: "pn-depth-seg" });
      const curMapBorder: BorderWeight = this.doc.borderWeight ?? "normal";
      const mapBorderChoices: Array<[BorderWeight, string]> = [
        ["thin", "Thin"],
        ["normal", "Normal"],
        ["bold", "Bold"]
      ];
      for (const [val, label] of mapBorderChoices) {
        const b = mapBorderSeg.createEl("button", {
          cls: `pn-depth-btn ${curMapBorder === val ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" }
        });
        b.onclick = () => {
          this.commitChange(() => {
            this.doc.borderWeight = val;
          });
          this.renderViewPopover();
        };
      }

      drawer.createDiv({ cls: "pn-pop-divider" });

      const allSelected = this.boxes.length > 0 && this.selectedNodeIds.size === this.boxes.length;
      const advActRow = drawer.createDiv({ cls: "pn-pop-row" });
      advActRow.createSpan({ cls: "pn-pop-label", text: "Actions" });
      const advActSeg = advActRow.createDiv({ cls: "pn-depth-seg" });

      const selAllBtn = advActSeg.createEl("button", {
        cls: `pn-depth-btn ${allSelected ? "is-active" : ""}`,
        text: allSelected ? "Clear" : "Select All",
        attr: { type: "button", title: "Select all nodes (Cmd+A)" }
      });
      selAllBtn.onclick = () => {
        if (allSelected) {
          this.selectOnly(null);
          this.renderAll();
        } else {
          this.selectAllNodes();
        }
      };

      const undoAdvBtn = advActSeg.createEl("button", {
        cls: "pn-depth-btn",
        text: "Undo",
        attr: { type: "button", title: "Undo (Cmd+Z)" }
      });
      undoAdvBtn.disabled = !this.history.canUndo();
      undoAdvBtn.onclick = () => this.undo();

      const redoAdvBtn = advActSeg.createEl("button", {
        cls: "pn-depth-btn",
        text: "Redo",
        attr: { type: "button", title: "Redo (Cmd+Shift+Z)" }
      });
      redoAdvBtn.disabled = !this.history.canRedo();
      redoAdvBtn.onclick = () => this.redo();
    }
  }

  private renderConnectBanner(): void {
    if (!this.connectSourceId) {
      this.bannerEl.addClass("pn-hidden");
      return;
    }
    this.bannerEl.removeClass("pn-hidden");
    this.bannerEl.empty();
    this.bannerEl.createSpan({
      text: "Connection Mode: Click another node to draw a cross-connection, or press Esc to cancel."
    });
    const cancel = this.bannerEl.createEl("button", { cls: "pn-tb-btn", text: "Cancel" });
    cancel.onclick = () => {
      this.connectSourceId = null;
      this.renderAll();
    };
  }

  private renderTouchBar(): void {
    if (!this.touchBarEl) return;
    const isMobile = document.body.classList.contains("is-mobile");
    const box = this.selectedNodeId ? this.boxMap.get(this.selectedNodeId) : undefined;
    if (!isMobile || !box || this.editingNodeId) {
      this.touchBarEl.addClass("pn-hidden");
      this.touchBarEl.empty();
      return;
    }

    this.touchBarEl.removeClass("pn-hidden");
    this.touchBarEl.empty();

    const found = this.findNodeAndParent(box.node.id);
    const hasParent = Boolean(found?.parent);

    const addBtn = (
      icon: string,
      label: string,
      title: string,
      onClick: (btnEl: HTMLButtonElement) => void,
      extraCls = ""
    ) => {
      const btn = this.touchBarEl.createEl("button", {
        cls: `pn-touch-btn ${extraCls}`.trim(),
        attr: { title, "aria-label": title }
      });
      const iconWrap = btn.createSpan({ cls: "pn-touch-btn-icon" });
      setIcon(iconWrap, icon);
      if (label) {
        btn.createSpan({ cls: "pn-touch-btn-label", text: label });
      }
      btn.onclick = (e) => {
        e.stopPropagation();
        btn.blur();
        onClick(btn);
      };
    };

    addBtn("pencil", "Edit", "Edit Node Text", () => {
      this.startEditing(box.node.id);
    });

    addBtn("plus", "Child", "Add Child Node", () => {
      this.addChildToSelected();
    });

    if (hasParent) {
      addBtn("corner-down-right", "Sibling", "Add Sibling Node", () => {
        this.addSiblingToSelected();
      });
    }

    const touchTaskStats = this.getDescendantTaskStats(box.node);
    if (touchTaskStats.done > 0) {
      const ownerRoot = this.findNodeAndParent(box.node.id)?.root ?? box.node;
      const hidingDone = this.isHideCompletedTasksForRoot(ownerRoot);
      addBtn(
        hidingDone ? "eye" : "eye-off",
        "Done",
        hidingDone ? "Show Completed Tasks" : "Hide Completed Tasks",
        () => {
          this.commitChange(() => {
            ownerRoot.hideCompletedTasks = !hidingDone;
          });
          if (this.viewPopoverOpen) this.renderViewPopover();
        },
        hidingDone ? "is-active" : ""
      );
    }

    addBtn(
      "sliders-horizontal",
      "Style",
      "Style Selected Node",
      () => {
        this.viewPopoverOpen = true;
        this.viewPopoverTab = "node";
        this.renderViewPopover();
        this.renderFloatingActions();
        this.renderTouchBar();
    this.renderAiBar();
      },
      this.viewPopoverOpen && this.viewPopoverTab === "node" ? "is-active" : ""
    );

    addBtn("more-horizontal", "", "More Node Actions", (btnEl) => {
      const rect = btnEl.getBoundingClientRect();
      this.openNodeContextMenu({ clientX: rect.left, clientY: rect.top - 8 }, box);
    });

    addBtn(
      "trash-2",
      "",
      "Delete Selected Node",
      () => {
        this.deleteSelectedNodes();
      },
      "is-danger"
    );
  }

  private updatePopoverZoomText(): void {
    const pct = this.viewPopoverEl?.querySelector(".pn-pop-zoom-pct");
    if (pct) {
      pct.textContent = `${Math.round(this.zoom * 100)}%`;
    }
  }

  private isTopDownLayout(): boolean {
    return (
      this.doc.layout === "vertical" ||
      this.doc.layout === "orgchart" ||
      this.doc.layout === "flowchart" ||
      this.doc.layout === "columns"
    );
  }

  private renderCanvas(theme: ReturnType<typeof getThemeVariant>): void {
    this.svgEl.replaceChildren();
    this.htmlLayerEl.empty();

    const focusedIds = this.getFocusedNodeIds();
    const isTopDown = this.isTopDownLayout();
    const parentIdsWithBoxes = new Set<string>();
    for (const b of this.boxes) {
      if (b.parentId) parentIdsWithBoxes.add(b.parentId);
    }

    const defs = document.createElementNS(SVG_NS, "defs");
    const createdArrowIds = new Map<string, string>();
    const ensureArrowMarker = (color: string, idOverride?: string): string => {
      const key = idOverride ?? color;
      const existing = createdArrowIds.get(key);
      if (existing) return existing;
      const safeId =
        idOverride ??
        `pn-arrow-${color.replace(/[^a-zA-Z0-9]/g, "") || "default"}-${createdArrowIds.size}`;
      const m = document.createElementNS(SVG_NS, "marker");
      m.setAttribute("id", safeId);
      m.setAttribute("viewBox", "0 0 10 10");
      m.setAttribute("refX", "8.5");
      m.setAttribute("refY", "5");
      m.setAttribute("markerWidth", "6.5");
      m.setAttribute("markerHeight", "6.5");
      m.setAttribute("orient", "auto-start-reverse");
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", "M 0 1.5 L 9 5 L 0 8.5 z");
      p.setAttribute("fill", color);
      m.appendChild(p);
      defs.appendChild(m);
      createdArrowIds.set(key, safeId);
      return safeId;
    };

    ensureArrowMarker(theme.connectionColor, "pn-arrow");

    // Native SVG drop-shadow filter so Soft / Raised shadows render reliably
    // on both iPadOS WebKit (WKWebView) and Desktop Electron (Chromium).
    const shadowLevel: MapShadowLevel =
      this.doc.shadowLevel ?? (this.doc.flatStyle ? "off" : "soft");
    const isLargeMap = this.boxes.length > 80;
    const isCanvasDark = this.isDarkMode();
    let shadowFilterId: string | null = null;
    if (shadowLevel !== "off" && !isLargeMap) {
      shadowFilterId = `pn-node-shadow-${this.svgInstanceId}`;
      const filterEl = document.createElementNS(SVG_NS, "filter");
      filterEl.setAttribute("id", shadowFilterId);
      filterEl.setAttribute("x", "-50%");
      filterEl.setAttribute("y", "-50%");
      filterEl.setAttribute("width", "200%");
      filterEl.setAttribute("height", "200%");
      filterEl.setAttribute("color-interpolation-filters", "sRGB");

      const feShadow = document.createElementNS(SVG_NS, "feDropShadow");
      if (shadowLevel === "raised") {
        feShadow.setAttribute("dx", "0");
        feShadow.setAttribute("dy", isCanvasDark ? "8" : "7");
        feShadow.setAttribute("stdDeviation", isCanvasDark ? "9.5" : "8");
        feShadow.setAttribute("flood-color", isCanvasDark ? "#000000" : "#0f172a");
        feShadow.setAttribute("flood-opacity", isCanvasDark ? "0.58" : "0.22");
      } else {
        feShadow.setAttribute("dx", "0");
        feShadow.setAttribute("dy", isCanvasDark ? "4" : "3");
        feShadow.setAttribute("stdDeviation", isCanvasDark ? "5" : "4");
        feShadow.setAttribute("flood-color", isCanvasDark ? "#000000" : "#0f172a");
        feShadow.setAttribute("flood-opacity", isCanvasDark ? "0.42" : "0.14");
      }
      filterEl.appendChild(feShadow);
      defs.appendChild(filterEl);
    }

    this.svgEl.appendChild(defs);

    const branchesGroup = document.createElementNS(SVG_NS, "g");
    const connectionsGroup = document.createElementNS(SVG_NS, "g");
    const shapesGroup = document.createElementNS(SVG_NS, "g");
    this.svgEl.appendChild(branchesGroup);
    this.svgEl.appendChild(connectionsGroup);
    this.svgEl.appendChild(shapesGroup);

    const horizAnchorHalfW = (sh: NodeShape, w: number): number => {
      if (sh === "star") return w * 0.16;
      if (sh === "honeycomb") return w * 0.42;
      if (sh === "circle" || sh === "diamond" || sh === "cloud") return w * 0.48;
      return w * 0.5;
    };
    const vertAnchorHalfH = (sh: NodeShape, h: number): number => {
      if (sh === "star") return h * 0.25;
      return h * 0.48;
    };

    const appendEdgeLabel = (
      label: string,
      lx: number,
      ly: number,
      color: string,
      dimmed: boolean,
      childId?: string,
      fading = false
    ) => {
      const lblEl = this.htmlLayerEl.createDiv({
        cls: `pn-edge-label ${dimmed ? "is-dimmed" : ""} ${fading ? "is-completing-fade" : ""}`,
        text: label
      });
      if (childId) {
        lblEl.dataset.childId = childId;
      }
      lblEl.setCssProps({
        left: `${lx}px`,
        top: `${ly}px`,
        "--pn-edge-label-color": color
      });
    };

    const tagBranchPath = (pathEl: SVGPathElement, box: LayoutNodeBox) => {
      const fading = this.isNodeVisuallyFading(box.node, box.depth === 0);
      pathEl.setAttribute("data-child-id", box.node.id);
      pathEl.setAttribute("class", `pn-branch-path ${fading ? "is-completing-fade" : ""}`);
      return fading;
    };

    // 1. Render branches from parent to child
    if (this.doc.layout === "fishbone") {
      const RIB_SLOPE = 0.42;
      // Draw central horizontal spine per root
      const rootBoxesList = this.boxes.filter((b) => b.depth === 0);
      for (const rBox of rootBoxesList) {
        const catBoxes = this.boxes.filter((b) => b.parentId === rBox.node.id && b.depth === 1);
        if (catBoxes.length === 0) continue;

        const rootLeftX = rBox.x - horizAnchorHalfW(this.resolveShape(rBox), rBox.width);
        let leftmostAnchorX = rootLeftX - 80;
        const ribAnchors = new Map<string, { anchorX: number; dir: -1 | 1; catBox: LayoutNodeBox }>();

        for (const cBox of catBoxes) {
          const dir: -1 | 1 = cBox.y < rBox.y ? -1 : 1;
          const dy = Math.abs(cBox.y - rBox.y);
          const anchorX = cBox.x + dy * RIB_SLOPE;
          ribAnchors.set(cBox.node.id, { anchorX, dir, catBox: cBox });
          if (anchorX - 36 < leftmostAnchorX) leftmostAnchorX = anchorX - 36;
        }

        const spineColor = rBox.color || theme.rootBorder;
        const spineMarker = ensureArrowMarker(spineColor);
        const spineEl = document.createElementNS(SVG_NS, "path");
        spineEl.setAttribute(
          "d",
          `M ${leftmostAnchorX.toFixed(1)} ${rBox.y.toFixed(1)} L ${(rootLeftX - 3).toFixed(1)} ${rBox.y.toFixed(1)}`
        );
        spineEl.setAttribute("fill", "none");
        spineEl.setAttribute("stroke", spineColor);
        spineEl.setAttribute("stroke-width", "3.2");
        spineEl.setAttribute("stroke-linecap", "round");
        spineEl.setAttribute("marker-end", `url(#${spineMarker})`);
        branchesGroup.appendChild(spineEl);

        // Diagonal ribs for each Level-1 category
        for (const cBox of catBoxes) {
          const info = ribAnchors.get(cBox.node.id);
          if (!info) continue;
          const isDimmed =
            focusedIds !== null && (!focusedIds.has(cBox.node.id) || !focusedIds.has(rBox.node.id));
          const cEdgeY =
            info.dir === -1
              ? cBox.y + vertAnchorHalfH(this.resolveShape(cBox), cBox.height)
              : cBox.y - vertAnchorHalfH(this.resolveShape(cBox), cBox.height);
          const cAttachX = info.anchorX - Math.abs(cEdgeY - rBox.y) * RIB_SLOPE;

          const ribEl = document.createElementNS(SVG_NS, "path");
          ribEl.setAttribute(
            "d",
            `M ${cAttachX.toFixed(1)} ${cEdgeY.toFixed(1)} L ${info.anchorX.toFixed(1)} ${rBox.y.toFixed(1)}`
          );
          ribEl.setAttribute("fill", "none");
          ribEl.setAttribute("stroke", cBox.color);
          ribEl.setAttribute("stroke-width", "2.4");
          ribEl.setAttribute("stroke-linecap", "round");
          if (isDimmed) ribEl.setAttribute("opacity", "0.16");
          branchesGroup.appendChild(ribEl);

          if (cBox.node.edgeLabel) {
            appendEdgeLabel(
              cBox.node.edgeLabel,
              (cAttachX + info.anchorX) / 2,
              (cEdgeY + rBox.y) / 2,
              cBox.color,
              isDimmed
            );
          }
        }

        // Sub-causes (depth >= 2): horizontal sub-bones into their category's diagonal rib
        const catForNode = new Map<string, string>();
        const mapToCat = (box: LayoutNodeBox): string | null => {
          if (box.depth === 1) return box.node.id;
          if (!box.parentId) return null;
          const cached = catForNode.get(box.node.id);
          if (cached) return cached;
          const p = this.boxMap.get(box.parentId);
          if (!p) return null;
          const res = mapToCat(p);
          if (res) catForNode.set(box.node.id, res);
          return res;
        };

        for (const box of this.boxes) {
          if (box.rootId !== rBox.node.id || box.depth < 2 || !box.parentId) continue;
          const parentBox = this.boxMap.get(box.parentId);
          if (!parentBox) continue;
          const catId = mapToCat(box);
          const ribInfo = catId ? ribAnchors.get(catId) : undefined;
          if (!ribInfo) continue;

          const isDimmed =
            focusedIds !== null && (!focusedIds.has(box.node.id) || !focusedIds.has(parentBox.node.id));
          const subRightX = box.x + horizAnchorHalfW(this.resolveShape(box), box.width);
          const distFromSpine = Math.abs(box.y - rBox.y);
          const ribXAtY = ribInfo.anchorX - distFromSpine * RIB_SLOPE;

          const subEl = document.createElementNS(SVG_NS, "path");
          subEl.setAttribute(
            "d",
            `M ${subRightX.toFixed(1)} ${box.y.toFixed(1)} L ${ribXAtY.toFixed(1)} ${box.y.toFixed(1)}`
          );
          subEl.setAttribute("fill", "none");
          subEl.setAttribute("stroke", box.color);
          subEl.setAttribute("stroke-width", box.depth === 2 ? "1.9" : "1.5");
          subEl.setAttribute("stroke-linecap", "round");
          if (box.node.style.lineStyle === "dashed") {
            subEl.setAttribute("stroke-dasharray", "5 4");
          }
          if (isDimmed) subEl.setAttribute("opacity", "0.16");
          const subFading = tagBranchPath(subEl, box);
          branchesGroup.appendChild(subEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(
              box.node.edgeLabel,
              (subRightX + ribXAtY) / 2,
              box.y - 10,
              box.color,
              isDimmed,
              box.node.id,
              subFading
            );
          }
        }
      }
    } else {
      for (const box of this.boxes) {
        if (!box.parentId) continue;
        const parentBox = this.boxMap.get(box.parentId);
        if (!parentBox) continue;

        const isDimmed =
          focusedIds !== null && (!focusedIds.has(box.node.id) || !focusedIds.has(parentBox.node.id));
        const lineStyle: BranchLineStyle = box.node.style.lineStyle ?? this.doc.defaultLineStyle;

        const childShape = this.resolveShape(box);
        const parentShape = this.resolveShape(parentBox);

        if (this.doc.layout === "logic") {
          const x1 = parentBox.x + horizAnchorHalfW(parentShape, parentBox.width);
          const y1 = parentBox.y;
          const x2 = box.x - horizAnchorHalfW(childShape, box.width);
          const y2 = box.y;
          const ortho = buildHorizontalOrthogonalBranchPath(x1, y1, x2, y2);
          const pathEl = document.createElementNS(SVG_NS, "path");
          pathEl.setAttribute("d", ortho.d);
          pathEl.setAttribute("fill", "none");
          pathEl.setAttribute("stroke", box.color);
          pathEl.setAttribute("stroke-width", "2");
          pathEl.setAttribute("stroke-linecap", "round");
          pathEl.setAttribute("stroke-linejoin", "round");
          if (lineStyle === "dashed") {
            pathEl.setAttribute("stroke-dasharray", "6 5");
          }
          if (isDimmed) pathEl.setAttribute("opacity", "0.16");
          const logicFading = tagBranchPath(pathEl, box);
          branchesGroup.appendChild(pathEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(
              box.node.edgeLabel,
              ortho.labelX,
              ortho.labelY,
              box.color,
              isDimmed,
              box.node.id,
              logicFading
            );
          }
          continue;
        }

        if (this.doc.layout === "orgchart" || this.doc.layout === "flowchart") {
          const isFlow = this.doc.layout === "flowchart";
          const x1 = parentBox.x;
          const y1 = parentBox.y + vertAnchorHalfH(parentShape, parentBox.height);
          const x2 = box.x;
          const y2 =
            box.y - vertAnchorHalfH(childShape, box.height) - (isFlow ? 3 : 0);
          const ortho = buildOrthogonalBranchPath(x1, y1, x2, y2);
          const pathEl = document.createElementNS(SVG_NS, "path");
          pathEl.setAttribute("d", ortho.d);
          pathEl.setAttribute("fill", "none");
          pathEl.setAttribute("stroke", box.color);
          pathEl.setAttribute("stroke-width", isFlow ? "2.2" : "2");
          pathEl.setAttribute("stroke-linecap", "round");
          pathEl.setAttribute("stroke-linejoin", "round");
          if (lineStyle === "dashed") {
            pathEl.setAttribute("stroke-dasharray", "6 5");
          }
          if (isFlow) {
            const arrowId = ensureArrowMarker(box.color);
            pathEl.setAttribute("marker-end", `url(#${arrowId})`);
          }
          if (isDimmed) pathEl.setAttribute("opacity", "0.16");
          const orgFading = tagBranchPath(pathEl, box);
          branchesGroup.appendChild(pathEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(
              box.node.edgeLabel,
              ortho.labelX,
              ortho.labelY,
              box.color,
              isDimmed,
              box.node.id,
              orgFading
            );
          }
          continue;
        }

        if (this.doc.layout === "columns") {
          if (box.depth === 1) {
            const x1 = parentBox.x;
            const y1 = parentBox.y + vertAnchorHalfH(parentShape, parentBox.height);
            const x2 = box.x;
            const y2 = box.y - vertAnchorHalfH(childShape, box.height);
            const ortho = buildOrthogonalBranchPath(x1, y1, x2, y2);
            const pathEl = document.createElementNS(SVG_NS, "path");
            pathEl.setAttribute("d", ortho.d);
            pathEl.setAttribute("fill", "none");
            pathEl.setAttribute("stroke", box.color);
            pathEl.setAttribute("stroke-width", "2.2");
            pathEl.setAttribute("stroke-linecap", "round");
            pathEl.setAttribute("stroke-linejoin", "round");
            if (isDimmed) pathEl.setAttribute("opacity", "0.16");
            const colFading = tagBranchPath(pathEl, box);
            branchesGroup.appendChild(pathEl);
            if (box.node.edgeLabel) {
              appendEdgeLabel(
                box.node.edgeLabel,
                ortho.labelX,
                ortho.labelY,
                box.color,
                isDimmed,
                box.node.id,
                colFading
              );
            }
          } else {
            // Crisp left-edge L-connector inside each column
            const childLeftX = box.x - horizAnchorHalfW(childShape, box.width);
            const stemX =
              box.depth === 2
                ? childLeftX - 12
                : Math.min(
                    parentBox.x - horizAnchorHalfW(parentShape, parentBox.width) + 10,
                    childLeftX - 12
                  );
            const startY = parentBox.y + vertAnchorHalfH(parentShape, parentBox.height);
            const r = Math.min(6, Math.max(0, childLeftX - stemX), Math.max(0, box.y - startY));
            const d = `M ${stemX.toFixed(1)} ${startY.toFixed(1)} L ${stemX.toFixed(1)} ${(box.y - r).toFixed(1)} Q ${stemX.toFixed(1)} ${box.y.toFixed(1)} ${(stemX + r).toFixed(1)} ${box.y.toFixed(1)} L ${childLeftX.toFixed(1)} ${box.y.toFixed(1)}`;
            const pathEl = document.createElementNS(SVG_NS, "path");
            pathEl.setAttribute("d", d);
            pathEl.setAttribute("fill", "none");
            pathEl.setAttribute("stroke", box.color);
            pathEl.setAttribute("stroke-width", "1.7");
            pathEl.setAttribute("stroke-linecap", "round");
            pathEl.setAttribute("stroke-linejoin", "round");
            if (lineStyle === "dashed") pathEl.setAttribute("stroke-dasharray", "5 4");
            if (isDimmed) pathEl.setAttribute("opacity", "0.16");
            const colSubFading = tagBranchPath(pathEl, box);
            branchesGroup.appendChild(pathEl);
            if (box.node.edgeLabel) {
              appendEdgeLabel(
                box.node.edgeLabel,
                stemX + 4,
                box.y - 10,
                box.color,
                isDimmed,
                box.node.id,
                colSubFading
              );
            }
          }
          continue;
        }

        let x1 = parentBox.x;
        let y1 = parentBox.y;
        let x2 = box.x;
        let y2 = box.y;
        let branchVertical = isTopDown;

        if (this.doc.layout === "timeline") {
          if (box.depth === 1) {
            const siblings = this.boxes.filter(
              (b) => b.parentId === box.parentId && b.depth === 1
            );
            const idx = siblings.findIndex((b) => b.node.id === box.node.id);
            const prevBox = idx > 0 ? siblings[idx - 1] : parentBox;
            x1 = prevBox.x;
            y1 = prevBox.y;
            x2 = box.x;
            y2 = box.y;
            branchVertical = false;
          } else {
            x1 = parentBox.x;
            y1 = parentBox.y;
            x2 = box.x;
            y2 = box.y;
            branchVertical = true;
          }
        } else if (isTopDown) {
          y1 = parentBox.y + vertAnchorHalfH(parentShape, parentBox.height);
          y2 = box.y - vertAnchorHalfH(childShape, box.height);
        } else if (this.doc.layout !== "radial") {
          const goesRight = box.x >= parentBox.x;
          const pHalf = horizAnchorHalfW(parentShape, parentBox.width);
          const cHalf = horizAnchorHalfW(childShape, box.width);
          x1 = goesRight ? parentBox.x + pHalf : parentBox.x - pHalf;
          x2 = goesRight ? box.x - cHalf : box.x + cHalf;
          if (parentShape === "line") {
            y1 = parentBox.y + parentBox.height / 2 - 1;
            x1 = goesRight ? x1 - 0.5 : x1 + 0.5;
          }
          if (childShape === "line") {
            y2 = box.y + box.height / 2 - 1;
            x2 = goesRight ? x2 + 0.5 : x2 - 0.5;
          }
        }

        const resolveLineWidth = (n: MindNode): number => {
          const bw: BorderWeight = n.style.borderWeight ?? this.doc.borderWeight ?? "normal";
          return bw === "thin" ? 1.5 : bw === "bold" ? 3.0 : 2.2;
        };
        const branch = buildBranchPath(
          x1,
          y1,
          x2,
          y2,
          lineStyle,
          box.depth,
          branchVertical,
          parentShape === "line" ? resolveLineWidth(parentBox.node) : undefined,
          childShape === "line" ? resolveLineWidth(box.node) : undefined
        );
        const pathEl = document.createElementNS(SVG_NS, "path");
        pathEl.setAttribute("d", branch.d);
        if (branch.filled) {
          pathEl.setAttribute("fill", box.color);
          pathEl.setAttribute("stroke", "none");
        } else {
          pathEl.setAttribute("fill", "none");
          pathEl.setAttribute("stroke", box.color);
          pathEl.setAttribute("stroke-width", String(branch.strokeWidth));
          pathEl.setAttribute("stroke-linecap", "round");
          if (branch.dashArray) {
            pathEl.setAttribute("stroke-dasharray", branch.dashArray);
          }
        }
        if (isDimmed) {
          pathEl.setAttribute("opacity", "0.16");
        }
        const branchFading = tagBranchPath(pathEl, box);
        branchesGroup.appendChild(pathEl);

        if (box.node.edgeLabel) {
          appendEdgeLabel(
            box.node.edgeLabel,
            (x1 + x2) / 2,
            (y1 + y2) / 2,
            box.color,
            isDimmed,
            box.node.id,
            branchFading
          );
        }
      }
    }

    // 2. Render cross-node connections
    const boxByMetaKey = new Map<string, LayoutNodeBox>();
    for (const b of this.boxes) {
      boxByMetaKey.set(b.node.metaKey, b);
    }

    for (const conn of this.doc.connections) {
      const fromBox = boxByMetaKey.get(conn.fromKey);
      const toBox = boxByMetaKey.get(conn.toKey);
      if (!fromBox || !toBox) continue;

      const isFlowchart = this.doc.layout === "flowchart";
      const connColor = conn.color || theme.connectionColor;
      const connMarkerId = ensureArrowMarker(connColor);

      let connPath: { d: string; midX: number; midY: number };
      if (isFlowchart) {
        const loopingUp = toBox.y < fromBox.y - 16;
        const fx = loopingUp
          ? fromBox.x + horizAnchorHalfW(this.resolveShape(fromBox), fromBox.width)
          : fromBox.x;
        const fy = loopingUp
          ? fromBox.y
          : fromBox.y + vertAnchorHalfH(this.resolveShape(fromBox), fromBox.height);
        const tx = loopingUp
          ? toBox.x + horizAnchorHalfW(this.resolveShape(toBox), toBox.width) + 3
          : toBox.x;
        const ty = loopingUp
          ? toBox.y
          : toBox.y - vertAnchorHalfH(this.resolveShape(toBox), toBox.height) - 3;
        connPath = buildOrthogonalConnectionPath(fx, fy, tx, ty);
      } else {
        connPath = buildConnectionPath(fromBox.x, fromBox.y, toBox.x, toBox.y);
      }

      const pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.setAttribute("d", connPath.d);
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke", connColor);
      pathEl.setAttribute("stroke-width", "2");
      if (!isFlowchart) {
        pathEl.setAttribute("stroke-dasharray", "6 4");
      }
      pathEl.setAttribute("stroke-linejoin", "round");
      pathEl.setAttribute("marker-end", `url(#${connMarkerId})`);
      pathEl.setAttribute("class", "pn-connection-path");
      connectionsGroup.appendChild(pathEl);

      if (conn.label) {
        const labelEl = this.htmlLayerEl.createDiv({
          cls: "pn-connection-label",
          text: conn.label
        });
        labelEl.setCssProps({
          left: `${connPath.midX}px`,
          top: `${connPath.midY}px`
        });
      }
    }

    // 3. Render node shapes (SVG) and node overlays (HTML)
    for (const box of this.boxes) {
      const isSelected = this.selectedNodeIds.has(box.node.id);
      const isDimmed = focusedIds !== null && !focusedIds.has(box.node.id);
      const shape = this.resolveShape(box);
      const isRoot = box.depth === 0;

      const fillMode: NodeFillMode =
        box.node.style.fillMode ??
        (box.node.style.fillColor || isRoot ? "solid" : "none");
      const baseFillTint =
        box.node.style.fillColor || (isRoot ? theme.rootFill : box.color);
      const fill =
        shape === "line"
          ? "none"
          : fillMode === "none"
            ? theme.nodeFill
            : fillMode === "soft"
              ? this.mixHexColors(baseFillTint, theme.nodeFill, 0.16)
              : baseFillTint;
      const baseStroke =
        box.node.style.borderColor || (isRoot ? theme.rootBorder : box.color);
      const hideBorder = Boolean(box.node.style.hideBorder) && shape !== "line";
      const stroke = hideBorder && !isSelected ? "none" : baseStroke;
      const canvasBg = this.doc.backgroundColor || theme.canvasBg;
      const surfaceColor = shape === "line" ? canvasBg : fill;
      const isDarkSurface = this.getAutoContrastTextColor(surfaceColor) === "#ffffff";
      const autoTextColor =
        shape !== "line" && fillMode === "solid"
          ? this.getAutoContrastTextColor(fill)
          : theme.nodeText;
      const textColor = box.node.style.textColor || autoTextColor;

      // SVG Shape
      const isFadingOut = this.isNodeVisuallyFading(box.node, isRoot);
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("transform", `translate(${box.x}, ${box.y})`);
      g.setAttribute("data-node-id", box.node.id);
      g.setAttribute(
        "class",
        `pn-node-shape-group ${isFadingOut ? "is-completing-fade" : ""}`
      );
      if (isDimmed) g.setAttribute("opacity", "0.2");

      const shapeD = buildNodeShapePath(shape, box.width, box.height);
      const shapePaths: SVGPathElement[] = [];

      // Optional concentric Halo Ring highlight behind key nodes
      if (box.node.style.halo && shape !== "line") {
        const haloColor =
          box.node.style.fillColor ||
          box.node.style.branchColor ||
          (isRoot ? theme.rootFill : box.color);
        const canvasBg = this.doc.backgroundColor || theme.canvasBg;

        const outerHalo = document.createElementNS(SVG_NS, "path");
        outerHalo.setAttribute("d", shapeD);
        outerHalo.setAttribute("fill", "none");
        outerHalo.setAttribute("stroke", haloColor);
        outerHalo.setAttribute("stroke-width", "18");
        outerHalo.setAttribute("stroke-opacity", "0.28");
        outerHalo.setAttribute("stroke-linejoin", "round");
        outerHalo.setAttribute("class", "pn-node-halo");
        g.appendChild(outerHalo);
        shapePaths.push(outerHalo);

        const gapRing = document.createElementNS(SVG_NS, "path");
        gapRing.setAttribute("d", shapeD);
        gapRing.setAttribute("fill", "none");
        gapRing.setAttribute("stroke", canvasBg);
        gapRing.setAttribute("stroke-width", "7");
        gapRing.setAttribute("stroke-linejoin", "round");
        g.appendChild(gapRing);
        shapePaths.push(gapRing);
      }

      const shapePath = document.createElementNS(SVG_NS, "path");
      shapePath.setAttribute("d", shapeD);
      shapePaths.push(shapePath);
      shapePath.setAttribute("fill", fill);
      shapePath.setAttribute("stroke", stroke);
      if (shape === "line") {
        shapePath.setAttribute("stroke-linecap", "round");
      }
      const effBorderWeight: BorderWeight =
        box.node.style.borderWeight ?? this.doc.borderWeight ?? "normal";
      const lineStrokeWidth = (() => {
        const effLineStyle = box.node.style.lineStyle ?? this.doc.defaultLineStyle;
        if (effLineStyle === "uniform" || effLineStyle === "dashed") {
          return String(Math.max(1.8, 4.4 - box.depth * 0.7));
        }
        return effBorderWeight === "thin" ? "1.5" : effBorderWeight === "bold" ? "3.0" : "2.2";
      })();
      const shapeStrokeWidth =
        effBorderWeight === "thin"
          ? isRoot
            ? "1.5"
            : "1.2"
          : effBorderWeight === "bold"
            ? isRoot
              ? "3.2"
              : "2.8"
            : isRoot
              ? "2.2"
              : "1.8";
      const selectedStrokeWidth =
        effBorderWeight === "bold" ? "3.6" : effBorderWeight === "thin" ? "2.4" : "3";
      shapePath.setAttribute(
        "stroke-width",
        hideBorder && !isSelected
          ? "0"
          : isSelected
            ? selectedStrokeWidth
            : shape === "line"
              ? lineStrokeWidth
              : shapeStrokeWidth
      );
      shapePath.setAttribute("class", `pn-node-shape ${isSelected ? "is-selected" : ""}`);
      if (shadowFilterId && shape !== "line") {
        shapePath.setAttribute("filter", `url(#${shadowFilterId})`);
      }
      g.appendChild(shapePath);
      shapesGroup.appendChild(g);

      // HTML Node Overlay
      const isFilledNode =
        shape !== "line" && fillMode === "solid" && !this.isNearWhiteHex(fill);
      const isDarkFill = isDarkSurface;
      const nodeEl = this.htmlLayerEl.createDiv({
        cls: `pn-node ${isRoot ? "is-root" : ""} ${isSelected ? "is-selected" : ""} ${
          isDimmed ? "is-dimmed" : ""
        } ${isFadingOut ? "is-completing-fade" : ""} ${shape === "star" ? "is-shape-star" : ""} ${
          isFilledNode ? "is-filled" : ""
        } ${isDarkFill ? "is-dark-fill" : ""}`
      });
      nodeEl.dataset.nodeId = box.node.id;
      nodeEl.style.left = `${box.x - box.width / 2}px`;
      nodeEl.style.top = `${box.y - box.height / 2}px`;
      nodeEl.style.width = `${box.width}px`;
      nodeEl.style.height = `${box.height}px`;
      nodeEl.style.color = textColor;
      if (shape === "star") {
        nodeEl.style.paddingBottom = `${Math.round(box.height * 0.10)}px`;
      }

      const activeSticker =
        box.node.style.sticker && box.node.style.sticker.value.trim().length > 0
          ? box.node.style.sticker
          : null;
      const isEditingThis = this.editingNodeId === box.node.id;
      const isIconOnly = Boolean(activeSticker?.hideText) && !isEditingThis;
      const stickerPos: StickerPosition = activeSticker?.position ?? "above";
      if (isIconOnly) {
        nodeEl.addClass("is-icon-only");
      }
      if (box.node.style.hideCountBadge) {
        nodeEl.addClass("is-hide-count");
      }
      const contentHost = activeSticker
        ? nodeEl.createDiv({
            cls: `pn-node-sticker-layout ${isIconOnly ? "is-icon-only-layout" : `is-pos-${stickerPos}`}`
          })
        : nodeEl;

      const taskStats = this.getDescendantTaskStats(box.node);
      const hasTaskControl =
        !box.node.style.hideTaskIndicator && (taskStats.total > 0 || Boolean(box.node.isTask));
      const taskRingColor = isFilledNode ? textColor : box.color;
      const taskCheckColor = isFilledNode
        ? fill
        : this.getAutoContrastTextColor(taskRingColor);

      const appendTaskControl = (host: HTMLElement) => {
        if (taskStats.total > 0) {
          const ownerRoot = this.findNodeAndParent(box.node.id)?.root ?? box.node;
          const hidingDone = this.isHideCompletedTasksForRoot(ownerRoot);
          const allDone = taskStats.done === taskStats.total;
          const ringBtn = host.createEl("button", {
            cls: "pn-task-btn pn-task-progress-btn",
            attr: { type: "button" }
          });
          const toggleHideDone = () => {
            this.commitChange(() => {
              ownerRoot.hideCompletedTasks = !hidingDone;
            });
            if (this.viewPopoverOpen) this.renderViewPopover();
          };
          const toggleAllTasks = () => {
            this.toggleAllDescendantTasksWithFade(box.node);
          };
          this.attachTooltip(ringBtn, {
            title: `${taskStats.done} / ${taskStats.total} completed`,
            subtitle: hidingDone && taskStats.done > 0 ? `${taskStats.done} hidden` : undefined,
            hints:
              taskStats.done > 0
                ? [
                    {
                      label: hidingDone ? "Show completed" : "Hide completed",
                      onClick: toggleHideDone
                    },
                    {
                      label: allDone ? "Uncheck all" : "Complete all",
                      onClick: toggleAllTasks
                    }
                  ]
                : [{ label: "Complete all", onClick: toggleAllTasks }]
          });
          this.appendProgressRingSvg(
            ringBtn,
            taskRingColor,
            taskStats.done,
            taskStats.total,
            taskCheckColor
          );
          ringBtn.onpointerdown = (e) => e.stopPropagation();
          ringBtn.onclick = (e) => {
            e.stopPropagation();
            if (e.altKey || taskStats.done === 0) {
              toggleAllTasks();
              return;
            }
            toggleHideDone();
          };
        } else if (box.node.isTask) {
          const cbBtn = host.createEl("button", {
            cls: `pn-task-btn ${box.node.taskChecked ? "is-checked" : ""}`,
            attr: {
              type: "button",
              role: "checkbox",
              "aria-checked": box.node.taskChecked ? "true" : "false",
              "aria-label": box.node.taskChecked ? "Mark task incomplete" : "Mark task complete"
            }
          });
          this.appendTaskCheckSvg(
            cbBtn,
            taskRingColor,
            Boolean(box.node.taskChecked),
            taskCheckColor
          );
          cbBtn.onpointerdown = (e) => e.stopPropagation();
          cbBtn.onclick = (e) => {
            e.stopPropagation();
            this.toggleTaskChecked(box.node);
          };
        }
      };

      if (isIconOnly && hasTaskControl) {
        appendTaskControl(contentHost);
      }

      if (activeSticker) {
        const defaultSz =
          activeSticker.type === "emoji" ? (isIconOnly ? 32 : 28) : isIconOnly ? 28 : 24;
        const hasCustomBox = Boolean(box.node.style.customWidth || box.node.style.customHeight);
        const isGeometricShape =
          shape === "circle" ||
          shape === "star" ||
          shape === "diamond" ||
          shape === "honeycomb";
        const iconFillRatio =
          shape === "circle"
            ? 0.62
            : shape === "star" || shape === "diamond" || shape === "honeycomb"
              ? 0.52
              : 0.78;
        const stickerSize =
          isIconOnly && (hasCustomBox || isGeometricShape)
            ? Math.max(
                16,
                Math.min(
                  120,
                  Math.round(
                    Math.min(
                      Math.max(16, box.width - (hasTaskControl ? 44 : 20)),
                      Math.max(16, box.height - 16)
                    ) * iconFillRatio
                  )
                )
              )
            : Math.max(14, Math.min(84, activeSticker.size ?? defaultSz));
        const stickerWrap = contentHost.createDiv({ cls: "pn-node-sticker-wrap" });
        stickerWrap.setCssProps({ "--pn-sticker-size": `${stickerSize}px` });

        if (activeSticker.type === "lucide") {
          const icoEl = stickerWrap.createSpan({ cls: "pn-node-sticker-icon" });
          const resolvedStickerColor =
            activeSticker.color || (isFilledNode ? textColor : box.color);
          icoEl.setCssStyles({ color: resolvedStickerColor });
          setIcon(icoEl, activeSticker.value);
        } else {
          stickerWrap.createSpan({
            cls: "pn-node-sticker-emoji",
            text: activeSticker.value
          });
        }

        if (!isIconOnly) {
          const resizeHandle = stickerWrap.createDiv({
            cls: "pn-sticker-resize-handle"
          });
          this.attachTooltip(resizeHandle, "Drag to resize icon");
          resizeHandle.onpointerdown = (e) => {
            e.stopPropagation();
            e.preventDefault();
            const startX = e.clientX;
            const startY = e.clientY;
            const startSize = stickerSize;
            let latestSize = startSize;

            const onMove = (ev: PointerEvent) => {
              const delta =
                ((ev.clientX - startX + (ev.clientY - startY)) * 0.45) / Math.max(0.3, this.zoom);
              latestSize = Math.max(16, Math.min(76, Math.round(startSize + delta)));
              stickerWrap.setCssProps({ "--pn-sticker-size": `${latestSize}px` });
            };
            const onUp = () => {
              window.removeEventListener("pointermove", onMove);
              window.removeEventListener("pointerup", onUp);
              const sizeDelta = latestSize - startSize;
              if (sizeDelta !== 0 && box.node.style.sticker) {
                const targetIds =
                  this.selectedNodeIds.size > 1 && this.selectedNodeIds.has(box.node.id)
                    ? Array.from(this.selectedNodeIds)
                    : [box.node.id];
                this.commitChange(() => {
                  for (const id of targetIds) {
                    const found = this.findNodeAndParent(id);
                    const targetSticker = found?.node.style.sticker;
                    if (targetSticker) {
                      const base =
                        targetSticker.size ?? (targetSticker.type === "emoji" ? 28 : 24);
                      targetSticker.size = Math.max(16, Math.min(76, Math.round(base + sizeDelta)));
                    }
                  }
                });
              }
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
          };
        }
      }

      if (!isIconOnly) {
        const contentRow = contentHost.createDiv({ cls: "pn-node-row" });

        if (hasTaskControl) {
          appendTaskControl(contentRow);
        }

        if (isEditingThis) {
          const input = contentRow.createEl("textarea", {
            cls: "pn-node-editor",
            attr: { rows: "1" }
          });
          input.value = box.node.text;
          input.setCssStyles({ color: textColor, caretColor: textColor });
          const autoSize = () => {
            const draftNode: MindNode = {
              ...box.node,
              text: input.value || "Topic",
              style: {
                ...box.node.style,
                customWidth: undefined,
                customHeight: undefined
              }
            };
            const measured = measureNodeSize(draftNode, box.depth);
            const liveW = Math.max(box.width, measured.width);

            nodeEl.setCssStyles({
              left: `${box.x - liveW / 2}px`,
              width: `${liveW}px`
            });

            input.setCssStyles({ height: "auto" });
            const textH = Math.max(18, input.scrollHeight);
            input.setCssStyles({ height: `${textH}px` });

            const stickerVertBonus =
              activeSticker && (stickerPos === "above" || stickerPos === "below")
                ? (activeSticker.size ?? (activeSticker.type === "emoji" ? 28 : 24)) + 10
                : 0;
            const padY = isRoot ? 20 : 14;
            const liveH = Math.max(box.height, measured.height, textH + padY + stickerVertBonus);

            nodeEl.setCssStyles({
              top: `${box.y - liveH / 2}px`,
              height: `${liveH}px`
            });

            const nextD = buildNodeShapePath(shape, liveW, liveH);
            for (const p of shapePaths) {
              p.setAttribute("d", nextD);
            }
          };
          input.oninput = autoSize;
          input.onpointerdown = (e) => e.stopPropagation();
          input.onkeydown = (e) => {
            e.stopPropagation();
            if (e.key === "Tab") {
              e.preventDefault();
              this.finishEditing(box.node.id, input.value, false);
              this.addChildToSelected();
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              this.finishEditing(box.node.id, input.value, false);
            } else if (e.key === "Escape") {
              e.preventDefault();
              this.editingNodeId = null;
              this.renderAll();
              this.stageEl.focus({ preventScroll: true });
            }
          };
          input.onblur = () => {
            if (this.editingNodeId === box.node.id) {
              this.finishEditing(box.node.id, input.value, true);
            }
          };
          window.requestAnimationFrame(() => {
            autoSize();
            input.focus();
            input.select();
          });
        } else {
          const textEl = contentRow.createDiv({
            cls: `pn-node-text ${box.node.isTask && box.node.taskChecked ? "is-done" : ""}`
          });
          this.renderFormattedText(textEl, box.node.text);
        }
      }

      // Visual tags pills
      if (box.node.visualTags && box.node.visualTags.length > 0) {
        const tagsRow = nodeEl.createDiv({ cls: "pn-tags-row" });
        for (const tag of box.node.visualTags) {
          const pill = tagsRow.createSpan({ cls: "pn-tag-pill", text: tag });
          pill.style.borderColor = box.color;
        }
      }

      // Fold/Unfold button(s) on nodes with children
      const isRootSplit = isRoot && this.isBalancedLayout();
      const hasVisibleChildren = parentIdsWithBoxes.has(box.node.id);
      const hasChildren = box.hiddenCount > 0 || hasVisibleChildren;
      const isRootFullyCollapsed =
        isRootSplit &&
        (Boolean(box.node.collapsed) ||
          (Boolean(this.doc.maxDepth && this.doc.maxDepth === 1) &&
            !this.expandedOverrideIds.has(box.node.id)));

      let splitHasLeftFold = false;
      let splitHasRightFold = false;

      if (hasChildren && isRootSplit && !isRootFullyCollapsed) {
        const hideCompleted = this.isHideCompletedTasksForRoot(box.node);
        const eligibleChildren = box.node.children.filter(
          (c) => !(hideCompleted && isNodeHiddenByCompletedFilter(c, false, this.completingNodeIds))
        );
        const leftChildren: MindNode[] = [];
        const rightChildren: MindNode[] = [];
        eligibleChildren.forEach((child, idx) => {
          const s = this.resolveRootChildSide(child, idx);
          if (s === "left") leftChildren.push(child);
          else rightChildren.push(child);
        });

        const mountRootSideFold = (side: "left" | "right", childrenOnSide: MindNode[]) => {
          if (childrenOnSide.length === 0) return;
          if (side === "left") splitHasLeftFold = true;
          else splitHasRightFold = true;

          const hiddenDirect = childrenOnSide.filter((c) => Boolean(c.hidden));
          const hiddenCountOnSide = hiddenDirect.reduce(
            (acc, c) => acc + 1 + countDescendants(c, hideCompleted, this.completingNodeIds),
            0
          );
          const hasVisibleOnSide = hiddenDirect.length < childrenOnSide.length;
          const isFoldedOnSide = hiddenCountOnSide > 0;
          const isPartialOnSide = isFoldedOnSide && hasVisibleOnSide;
          const sideLabel = side === "left" ? "Left" : "Right";

          const foldBtn = nodeEl.createEl("button", {
            cls: `pn-fold-btn ${side === "left" ? "is-left" : "is-right"} ${
              isFoldedOnSide ? "is-collapsed" : ""
            } ${isPartialOnSide ? "is-partial" : ""}`
          });
          if (isFoldedOnSide) {
            const preview = this.buildHiddenPreviewItems(hiddenDirect, box.color);
            this.attachTooltip(foldBtn, {
              title: `${hiddenCountOnSide} hidden on ${side}`,
              subtitle: "Click to expand",
              items: preview.items,
              moreCount: preview.moreCount
            });
          } else {
            this.attachTooltip(foldBtn, `Collapse ${sideLabel} Side`);
          }
          if (isFoldedOnSide) {
            foldBtn.createSpan({
              cls: "pn-fold-count",
              text: isPartialOnSide ? `+${hiddenCountOnSide}` : `${hiddenCountOnSide}`
            });
            const expandIco = foldBtn.createSpan({ cls: "pn-fold-hover-ico" });
            setIcon(expandIco, side === "left" ? "chevron-left" : "chevron-right");
          } else {
            setIcon(foldBtn, side === "left" ? "chevron-right" : "chevron-left");
          }
          foldBtn.setCssProps({
            "--pn-fold-color": box.color,
            "--pn-fold-fg": this.getAutoContrastTextColor(box.color)
          });
          foldBtn.onpointerdown = (e) => e.stopPropagation();
          foldBtn.onclick = (e) => {
            e.stopPropagation();
            this.toggleRootSideFold(box.node, side);
          };
        };

        mountRootSideFold("left", leftChildren);
        mountRootSideFold("right", rightChildren);
      } else if (hasChildren) {
        if (isRootSplit) splitHasRightFold = true;
        const isFoldedNow = box.hiddenCount > 0;
        const isPartialCollapse = isFoldedNow && hasVisibleChildren;
        const foldBtn = nodeEl.createEl("button", {
          cls: `pn-fold-btn ${box.side === "left" ? "is-left" : "is-right"} ${
            isFoldedNow ? "is-collapsed" : ""
          } ${isPartialCollapse ? "is-partial" : ""}`
        });
        if (isFoldedNow) {
          const hiddenList = isPartialCollapse
            ? box.node.children.filter((c) => Boolean(c.hidden))
            : box.node.children;
          const preview = this.buildHiddenPreviewItems(hiddenList, box.color);
          this.attachTooltip(foldBtn, {
            title: `${box.hiddenCount} hidden`,
            subtitle: "Click to expand",
            items: preview.items,
            moreCount: preview.moreCount
          });
        } else {
          this.attachTooltip(foldBtn, "Collapse Branch");
        }
        if (isFoldedNow) {
          foldBtn.createSpan({
            cls: "pn-fold-count",
            text: isPartialCollapse ? `+${box.hiddenCount}` : `${box.hiddenCount}`
          });
          const expandIco = foldBtn.createSpan({ cls: "pn-fold-hover-ico" });
          setIcon(expandIco, box.side === "left" ? "chevron-left" : "chevron-right");
        } else {
          setIcon(foldBtn, box.side === "left" ? "chevron-right" : "chevron-left");
        }
        foldBtn.setCssProps({
          "--pn-fold-color": box.color,
          "--pn-fold-fg": this.getAutoContrastTextColor(box.color)
        });
        foldBtn.onpointerdown = (e) => e.stopPropagation();
        foldBtn.onclick = (e) => {
          e.stopPropagation();
          this.toggleBranchFold(box);
        };
      }

      // Quick '+' add-child handle(s) on hover (click or drag off to create a child)
      if (isRootSplit) {
        nodeEl.addClass("pn-root-split");
        nodeEl.onpointermove = (e) => {
          const rect = nodeEl.getBoundingClientRect();
          const isLeftHalf = e.clientX < rect.left + rect.width / 2;
          nodeEl.toggleClass("is-hover-left", isLeftHalf);
          nodeEl.toggleClass("is-hover-right", !isLeftHalf);
        };
        nodeEl.onpointerleave = () => {
          nodeEl.removeClass("is-hover-left");
          nodeEl.removeClass("is-hover-right");
        };
      }

      const mountAddHandle = (
        posCls: "is-left" | "is-right" | "is-bottom",
        sideArg: "left" | "right" | undefined,
        offsetForFold: boolean
      ) => {
        const btn = nodeEl.createEl("button", {
          cls: `pn-add-child-btn ${posCls} ${offsetForFold ? "has-fold" : ""}`,
          text: "+"
        });
        this.attachTooltip(btn, {
          title: "Add child node",
          subtitle: "Click or drag"
        });
        btn.setCssProps({
          "--pn-add-color": box.color,
          "--pn-add-hover-fg": this.getAutoContrastTextColor(box.color)
        });
        btn.onpointerdown = (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          if (this.editingNodeId) {
            const activeInput = this.htmlLayerEl.querySelector("textarea.pn-node-editor");
            if (activeInput?.instanceOf(HTMLTextAreaElement)) {
              this.finishEditing(this.editingNodeId, activeInput.value, true);
            }
          }
          const stageRect = this.stageEl.getBoundingClientRect();
          this.dragState = {
            mode: "add-child",
            parentId: box.node.id,
            side: sideArg,
            color: box.color,
            startClientX: e.clientX,
            startClientY: e.clientY,
            moved: false,
            ghostPathEl: null,
            ghostNodeEl: null,
            dropWorldX: (e.clientX - stageRect.left - this.panX) / this.zoom,
            dropWorldY: (e.clientY - stageRect.top - this.panY) / this.zoom
          };
          this.safeSetPointerCapture(this.stageEl, e.pointerId);
        };
      };

      if (isRootSplit) {
        mountAddHandle("is-left", "left", splitHasLeftFold);
        mountAddHandle("is-right", "right", splitHasRightFold);
      } else {
        const posCls =
          this.isTopDownLayout()
            ? "is-bottom"
            : box.side === "left"
              ? "is-left"
              : "is-right";
        const sideArg = box.side === "left" ? "left" : box.side === "right" ? "right" : undefined;
        mountAddHandle(posCls, sideArg, hasChildren && posCls !== "is-bottom");
      }

      // Corner drag-resize handle on selected nodes (double-click to reset size)
      if (isSelected) {
        const resizeHandle = nodeEl.createDiv({
          cls: "pn-resize-handle"
        });
        this.attachTooltip(resizeHandle, {
          title: this.selectedNodeIds.size > 1 ? "Resize selected nodes" : "Resize node",
          subtitle: "Double-click to reset"
        });
        resizeHandle.onpointerdown = (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          if (this.editingNodeId) {
            const activeInput = this.htmlLayerEl.querySelector("textarea.pn-node-editor");
            if (activeInput?.instanceOf(HTMLTextAreaElement)) {
              this.finishEditing(this.editingNodeId, activeInput.value, true);
            }
          }
          const targetIds =
            this.selectedNodeIds.size > 1 && this.selectedNodeIds.has(box.node.id)
              ? Array.from(this.selectedNodeIds)
              : [box.node.id];
          const targets = targetIds
            .map((id) => {
              const b = this.boxMap.get(id);
              if (!b) return null;
              const targetShape = this.resolveShape(b);
              return {
                id,
                startW: b.width,
                startH: b.height,
                keepSquare: targetShape === "circle" || targetShape === "star"
              };
            })
            .filter((t): t is NonNullable<typeof t> => t !== null);

          this.dragState = {
            mode: "resize",
            nodeId: box.node.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            targets,
            moved: false
          };
          this.safeSetPointerCapture(this.stageEl, e.pointerId);
        };
        resizeHandle.ondblclick = (e) => {
          e.stopPropagation();
          const resetIds =
            this.selectedNodeIds.size > 1 && this.selectedNodeIds.has(box.node.id)
              ? Array.from(this.selectedNodeIds)
              : [box.node.id];
          this.commitChange(() => {
            for (const id of resetIds) {
              const found = this.findNodeAndParent(id);
              if (found) {
                found.node.style.customWidth = undefined;
                found.node.style.customHeight = undefined;
              }
            }
          });
        };
      }

      nodeEl.onpointerdown = (e) => this.handleNodePointerDown(e, box);
      nodeEl.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - this.lastMenuOpenTime < 650) return;
        this.openNodeContextMenu(e, box);
      };
      nodeEl.ondblclick = (e) => {
        e.stopPropagation();
        this.startEditing(box.node.id);
      };
    }
  }

  private getDescendantTaskStats(node: MindNode): { total: number; done: number } {
    let total = 0;
    let done = 0;
    const walk = (n: MindNode) => {
      for (const child of n.children) {
        if (child.isTask) {
          total += 1;
          if (child.taskChecked) done += 1;
        }
        walk(child);
      }
    };
    walk(node);
    return { total, done };
  }

  private updatePureTasksHeaderState(): void {
    if (!this.pureTasksActionEl || !this.file) return;
    const pluginsApi = (
      this.app as unknown as {
        plugins?: { getPlugin?: (id: string) => unknown };
      }
    ).plugins;
    const ptPlugin = pluginsApi?.getPlugin?.("pure-tasks") as
      | { isFileTrackedInPureTasks?: (file: TFile) => boolean }
      | undefined;
    let tracked = false;
    if (ptPlugin?.isFileTrackedInPureTasks) {
      tracked = ptPlugin.isFileTrackedInPureTasks(this.file);
    } else {
      const fm: Record<string, unknown> | undefined =
        this.app.metadataCache.getFileCache(this.file)?.frontmatter;
      tracked = Boolean(fm && (fm["pure-task"] === true || fm["pure_task"] === true));
    }
    this.pureTasksActionEl.toggleClass("is-pt-tracked", tracked);
    this.pureTasksActionEl.setAttr(
      "aria-label",
      tracked ? "Pure Tasks Details" : "Add to Pure Tasks"
    );
  }

  private notifyPureTasksCompletions(
    changes: Array<{ title: string; completed: boolean }>
  ): void {
    if (!this.file || changes.length === 0) return;
    const pluginsApi = (
      this.app as unknown as {
        plugins?: {
          getPlugin?: (id: string) => unknown;
        };
      }
    ).plugins;
    const ptPlugin = pluginsApi?.getPlugin?.("pure-tasks") as
      | {
          recordExternalTaskCompletions?: (
            file: TFile,
            changes: Array<{ title: string; completed: boolean }>
          ) => Promise<void>;
        }
      | undefined;
    if (ptPlugin?.recordExternalTaskCompletions) {
      void ptPlugin.recordExternalTaskCompletions(this.file, changes);
    }
  }

  private toggleAllDescendantTasks(node: MindNode, markCompletingForFade = false): string[] {
    const { total, done } = this.getDescendantTaskStats(node);
    const nextVal = done < total;
    const changes: Array<{ title: string; completed: boolean }> = [];
    const newlyCompletedIds: string[] = [];
    if (node.isTask && Boolean(node.taskChecked) !== nextVal) {
      node.taskChecked = nextVal;
      changes.push({ title: node.text, completed: nextVal });
      if (nextVal) newlyCompletedIds.push(node.id);
    }
    const walk = (n: MindNode) => {
      for (const child of n.children) {
        if (child.isTask && Boolean(child.taskChecked) !== nextVal) {
          child.taskChecked = nextVal;
          changes.push({ title: child.text, completed: nextVal });
          if (nextVal) newlyCompletedIds.push(child.id);
        }
        walk(child);
      }
    };
    walk(node);
    const synced = this.syncAncestorTaskStates(node.id, markCompletingForFade);
    changes.push(...synced.changes);
    newlyCompletedIds.push(...synced.newlyCompletedIds);
    if (changes.length > 0) {
      this.notifyPureTasksCompletions(changes);
    }
    return newlyCompletedIds;
  }

  private toggleAllDescendantTasksWithFade(node: MindNode): void {
    const found = this.findNodeAndParent(node.id);
    const hideCompleted = this.isHideCompletedTasksForRoot(found?.root ?? node);
    const { total, done } = this.getDescendantTaskStats(node);
    const completing = done < total;

    if (completing && hideCompleted) {
      const pendingIds: string[] = [];
      const collect = (n: MindNode) => {
        if (n.isTask && !n.taskChecked) pendingIds.push(n.id);
        for (const c of n.children) collect(c);
      };
      collect(node);
      for (const id of pendingIds) {
        this.cancelCompletingFade(id);
        this.completingNodeIds.add(id);
      }
      let newlyCompleted: string[] = [];
      this.commitChange(() => {
        newlyCompleted = this.toggleAllDescendantTasks(node, true);
      });
      this.scheduleCompletedNodeFade(newlyCompleted);
    } else {
      const clearSubtree = (n: MindNode) => {
        this.cancelCompletingFade(n.id);
        for (const c of n.children) clearSubtree(c);
      };
      clearSubtree(node);
      this.commitChange(() => {
        this.toggleAllDescendantTasks(node, false);
      });
    }
  }

  private appendTaskCheckSvg(
    container: HTMLElement,
    color: string,
    checked: boolean,
    checkColor: string
  ): void {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");

    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", "8");
    circle.setAttribute("cy", "8");
    if (checked) {
      circle.setAttribute("r", "6.8");
      circle.setAttribute("fill", color);
      svg.appendChild(circle);

      const check = document.createElementNS(SVG_NS, "path");
      check.setAttribute("d", "M4.8 8.2 L7 10.4 L11.3 5.7");
      check.setAttribute("fill", "none");
      check.setAttribute("stroke", checkColor);
      check.setAttribute("stroke-width", "1.9");
      check.setAttribute("stroke-linecap", "round");
      check.setAttribute("stroke-linejoin", "round");
      svg.appendChild(check);
    } else {
      circle.setAttribute("r", "6.2");
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", color);
      circle.setAttribute("stroke-width", "1.75");
      svg.appendChild(circle);
    }
    container.appendChild(svg);
  }

  private appendProgressRingSvg(
    container: HTMLElement,
    color: string,
    done: number,
    total: number,
    checkColor: string
  ): void {
    if (total > 0 && done >= total) {
      this.appendTaskCheckSvg(container, color, true, checkColor);
      return;
    }

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");

    const r = 5.8;
    const circ = 2 * Math.PI * r;
    const pct = total > 0 ? done / total : 0;

    const track = document.createElementNS(SVG_NS, "circle");
    track.setAttribute("cx", "8");
    track.setAttribute("cy", "8");
    track.setAttribute("r", String(r));
    track.setAttribute("fill", "none");
    track.setAttribute("stroke", color);
    track.setAttribute("stroke-opacity", "0.28");
    track.setAttribute("stroke-width", "2.1");
    svg.appendChild(track);

    if (pct > 0) {
      const arc = document.createElementNS(SVG_NS, "circle");
      arc.setAttribute("cx", "8");
      arc.setAttribute("cy", "8");
      arc.setAttribute("r", String(r));
      arc.setAttribute("fill", "none");
      arc.setAttribute("stroke", color);
      arc.setAttribute("stroke-width", "2.1");
      arc.setAttribute("stroke-dasharray", `${(pct * circ).toFixed(2)} ${circ.toFixed(2)}`);
      arc.setAttribute("stroke-linecap", "round");
      arc.setAttribute("transform", "rotate(-90 8 8)");
      svg.appendChild(arc);
    }

    container.appendChild(svg);
  }

  private isBalancedLayout(): boolean {
    return this.doc.layout === "mindmap" || this.doc.layout === "line";
  }

  private resolveShape(box: LayoutNodeBox): NodeShape {
    if (this.doc.layout === "line" && box.depth > 0) return "line";
    if (box.node.style.shape) return box.node.style.shape;
    if (box.depth === 0) return "rounded";
    return this.plugin.settings.defaultShape;
  }

  private renderFormattedText(container: HTMLElement, raw: string): void {
    container.empty();
    const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[\[[^\]]+\]\])/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        container.appendText(raw.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
        container.createEl("strong", { text: token.slice(2, -2) });
      } else if (token.startsWith("*") && token.endsWith("*")) {
        container.createEl("em", { text: token.slice(1, -1) });
      } else if (token.startsWith("`") && token.endsWith("`")) {
        container.createEl("code", { text: token.slice(1, -1) });
      } else if (token.startsWith("[[") && token.endsWith("]]")) {
        const inner = token.slice(2, -2);
        const [target, alias] = inner.split("|");
        const link = container.createEl("a", {
          cls: "pn-wikilink",
          text: alias || target
        });
        link.onpointerdown = (e) => e.stopPropagation();
        link.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          void this.app.workspace.openLinkText(target, this.file?.path ?? "", e.metaKey || e.ctrlKey);
        };
      }
      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < raw.length) {
      container.appendText(raw.slice(lastIndex));
    }
  }

  // ==================== OUTLINE PANEL ====================

  private renderOutline(): void {
    this.outlineEl.empty();

    const list = this.outlineEl.createDiv({ cls: "pn-outline-list" });
    let draggedOutlineId: string | null = null;

    const clearDropIndicators = () => {
      list.querySelectorAll(".pn-drop-before, .pn-drop-after, .pn-drop-inside").forEach((el) => {
        el.removeClass("pn-drop-before");
        el.removeClass("pn-drop-after");
        el.removeClass("pn-drop-inside");
      });
    };

    const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const visibleOutlineIds: string[] = [];

    const renderItem = (
      container: HTMLElement,
      node: MindNode,
      depth: number,
      parent: MindNode | null,
      ownerRoot: MindNode,
      inheritedColor?: string
    ) => {
      const hideCompleted = this.isHideCompletedTasksForRoot(ownerRoot);
      const isOutlineHidden = (n: MindNode, isRoot: boolean): boolean => {
        if (!hideCompleted || isRoot) return false;
        return isNodeHiddenByCompletedFilter(n, false, this.completingNodeIds);
      };
      const getOutlineVisibleChildren = (n: MindNode): MindNode[] => {
        if (!hideCompleted) return n.children;
        return n.children.filter((child) => !isOutlineHidden(child, false));
      };
      if (isOutlineHidden(node, depth === 0)) {
        return;
      }
      if (depth > 0 && !this.boxMap.has(node.id)) {
        return;
      }
      visibleOutlineIds.push(node.id);
      const box = this.boxMap.get(node.id);
      const boxColor = box?.color;
      const branchColor =
        depth === 0
          ? node.style.branchColor || activeTheme.rootBorder
          : node.style.branchColor || boxColor || inheritedColor || activeTheme.branchPalette[0];

      const branch = container.createDiv({ cls: "pn-outline-branch" });
      if (depth >= 1) {
        branch.setCssProps({ "--pn-branch-color": branchColor });
      }
      const visibleChildren = getOutlineVisibleChildren(node);
      const canvasVisibleChildren = visibleChildren.filter((c) => this.boxMap.has(c.id));
      const hiddenCount = box?.hiddenCount ?? 0;
      const hasChildren = visibleChildren.length > 0;
      const isFullyCollapsed = hiddenCount > 0 && canvasVisibleChildren.length === 0;
      const isPartialCollapse = hiddenCount > 0 && canvasVisibleChildren.length > 0;
      const isOutlineFading = this.isNodeVisuallyFading(node, depth === 0);

      const row = branch.createDiv({
        cls: `pn-outline-item ${this.selectedNodeIds.has(node.id) ? "is-selected" : ""} ${
          hasChildren ? "has-children" : ""
        } ${depth === 0 ? "is-root" : "is-branch-colored"} ${
          node.isTask && node.taskChecked ? "is-done" : ""
        } ${isOutlineFading ? "is-completing-fade" : ""}`
      });
      row.dataset.nodeId = node.id;

      row.oncontextmenu = (e) => {
        if (!box) return;
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() - this.lastMenuOpenTime < 650) return;
        this.openNodeContextMenu(e, box);
      };

      const isEditingThisOutline = this.editingOutlineNodeId === node.id;
      const isMobile = document.body.classList.contains("is-mobile");
      if (parent && !isEditingThisOutline && !isMobile) {
        row.draggable = true;
        row.ondragstart = (e) => {
          draggedOutlineId = node.id;
          e.dataTransfer?.setData("text/plain", node.id);
          row.addClass("is-dragging");
        };
        row.ondragend = () => {
          draggedOutlineId = null;
          row.removeClass("is-dragging");
          clearDropIndicators();
        };
      }

      row.ondragover = (e) => {
        if (!draggedOutlineId || draggedOutlineId === node.id) return;
        if (this.isDescendant(draggedOutlineId, node.id)) return;
        e.preventDefault();
        clearDropIndicators();
        const rect = row.getBoundingClientRect();
        const relY = (e.clientY - rect.top) / rect.height;
        if (!parent || (relY > 0.25 && relY < 0.75)) {
          row.addClass("pn-drop-inside");
        } else if (relY <= 0.25) {
          row.addClass("pn-drop-before");
        } else {
          row.addClass("pn-drop-after");
        }
      };

      row.ondragleave = () => {
        row.removeClass("pn-drop-before");
        row.removeClass("pn-drop-after");
        row.removeClass("pn-drop-inside");
      };

      row.ondrop = (e) => {
        e.preventDefault();
        const sourceId = draggedOutlineId;
        const isBefore = row.hasClass("pn-drop-before");
        const isAfter = row.hasClass("pn-drop-after");
        clearDropIndicators();
        if (!sourceId || sourceId === node.id) return;
        if (this.isDescendant(sourceId, node.id)) return;
        const pos: "before" | "after" | "inside" = isBefore ? "before" : isAfter ? "after" : "inside";
        this.dropNodeInOutline(sourceId, node.id, pos);
      };

      const isDarkOutline =
        this.outlineEl.hasClass("is-outline-dark") ||
        (!this.outlineEl.hasClass("is-outline-light") &&
          document.body.classList.contains("theme-dark"));
      const outlineBranchColor = (() => {
        if (isDarkOutline) return branchColor;
        const rgb = this.parseHexRgb(branchColor);
        if (!rgb) return branchColor;
        const toLin = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        const lum = 0.2126 * toLin(rgb[0]) + 0.7152 * toLin(rgb[1]) + 0.0722 * toLin(rgb[2]);
        return lum > 0.62 ? this.mixHexColors(branchColor, "#78350f", 0.34) : branchColor;
      })();

      if (hasChildren) {
        const chev = row.createSpan({
          cls: `pn-outline-chev ${isFullyCollapsed ? "is-collapsed" : ""} ${
            depth === 0 ? "is-root-chev" : "is-colored-chev"
          }`
        });
        if (depth >= 1) {
          const chevCheckColor = this.getAutoContrastTextColor(outlineBranchColor);
          chev.setCssProps({
            "--pn-branch-color": outlineBranchColor,
            "--pn-chev-fg": chevCheckColor
          });
        }
        setIcon(chev, "chevron-right");
        chev.onclick = (e) => {
          e.stopPropagation();
          if (box) {
            this.toggleBranchFold(box);
          } else {
            this.commitChange(() => {
              node.collapsed = !node.collapsed;
            });
          }
        };
      } else if (!node.isTask && depth >= 1) {
        const dot = row.createSpan({ cls: "pn-outline-dot" });
        dot.setCssProps({ "--pn-branch-color": outlineBranchColor });
      }

      const outlineTaskStats = this.getDescendantTaskStats(node);
      const outlineRingColor =
        depth === 0
          ? isDarkOutline
            ? "#e2e8f0"
            : "#334155"
          : outlineBranchColor;
      const outlineCheckFg = this.getAutoContrastTextColor(outlineRingColor);

      if (outlineTaskStats.total > 0) {
        const hidingDone = this.isHideCompletedTasksForRoot(ownerRoot);
        const allDone = outlineTaskStats.done === outlineTaskStats.total;
        const ringBtn = row.createEl("button", {
          cls: "pn-task-btn pn-outline-task-btn",
          attr: { type: "button" }
        });
        const toggleOutlineHideDone = () => {
          this.commitChange(() => {
            ownerRoot.hideCompletedTasks = !hidingDone;
          });
          if (this.viewPopoverOpen) this.renderViewPopover();
        };
        const toggleOutlineAllTasks = () => {
          this.toggleAllDescendantTasksWithFade(node);
        };
        this.attachTooltip(ringBtn, {
          title: `${outlineTaskStats.done} / ${outlineTaskStats.total} completed`,
          subtitle:
            hidingDone && outlineTaskStats.done > 0
              ? `${outlineTaskStats.done} hidden`
              : undefined,
          hints:
            outlineTaskStats.done > 0
              ? [
                  {
                    label: hidingDone ? "Show completed" : "Hide completed",
                    onClick: toggleOutlineHideDone
                  },
                  {
                    label: allDone ? "Uncheck all" : "Complete all",
                    onClick: toggleOutlineAllTasks
                  }
                ]
              : [{ label: "Complete all", onClick: toggleOutlineAllTasks }]
        });
        this.appendProgressRingSvg(
          ringBtn,
          outlineRingColor,
          outlineTaskStats.done,
          outlineTaskStats.total,
          outlineCheckFg
        );
        ringBtn.onclick = (e) => {
          e.stopPropagation();
          if (e.altKey || outlineTaskStats.done === 0) {
            toggleOutlineAllTasks();
            return;
          }
          toggleOutlineHideDone();
        };
      } else if (node.isTask) {
        const cbBtn = row.createEl("button", {
          cls: `pn-task-btn pn-outline-task-btn ${node.taskChecked ? "is-checked" : ""}`,
          attr: {
            type: "button",
            role: "checkbox",
            "aria-checked": node.taskChecked ? "true" : "false",
            "aria-label": node.taskChecked ? "Mark task incomplete" : "Mark task complete"
          }
        });
        this.appendTaskCheckSvg(cbBtn, outlineRingColor, Boolean(node.taskChecked), outlineCheckFg);
        cbBtn.onclick = (e) => {
          e.stopPropagation();
          this.toggleTaskChecked(node);
        };
      }

      if (isEditingThisOutline) {
        const input = row.createEl("input", {
          type: "text",
          cls: "pn-outline-editor",
          value: node.text
        });
        input.onclick = (e) => e.stopPropagation();
        input.onpointerdown = (e) => e.stopPropagation();
        const commitOutlineEdit = () => {
          if (this.editingOutlineNodeId !== node.id) return;
          this.editingOutlineNodeId = null;
          const trimmed = input.value.trim();
          if (trimmed && trimmed !== node.text) {
            const isPrimaryRoot = this.doc.roots[0]?.id === node.id;
            const previousText = node.text;
            this.commitChange(() => {
              node.text = trimmed;
            });
            if (isPrimaryRoot) {
              void this.renameFileForRoot(trimmed, previousText);
            }
          } else {
            this.renderOutline();
          }
        };
        input.onkeydown = (e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            commitOutlineEdit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            this.editingOutlineNodeId = null;
            this.renderOutline();
          }
        };
        input.onblur = commitOutlineEdit;
        window.requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
      } else {
        const label = row.createSpan({ cls: "pn-outline-label" });
        this.renderFormattedText(label, node.text);
        row.onclick = (e) => {
          if (e.shiftKey) {
            e.preventDefault();
            const curIdx = visibleOutlineIds.indexOf(node.id);
            const anchorIdx = this.selectedNodeId
              ? visibleOutlineIds.indexOf(this.selectedNodeId)
              : -1;
            if (curIdx >= 0 && anchorIdx >= 0) {
              const start = Math.min(anchorIdx, curIdx);
              const end = Math.max(anchorIdx, curIdx);
              if (!e.metaKey && !e.ctrlKey) {
                this.selectedNodeIds.clear();
              }
              for (let i = start; i <= end; i++) {
                this.selectedNodeIds.add(visibleOutlineIds[i]);
              }
            } else {
              this.selectOnly(node.id);
            }
            this.renderAll();
            this.stageEl.focus({ preventScroll: true });
            return;
          }
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault();
            if (this.selectedNodeIds.has(node.id)) {
              this.selectedNodeIds.delete(node.id);
              if (this.selectedNodeId === node.id) {
                this.selectedNodeId = Array.from(this.selectedNodeIds)[0] ?? null;
              }
            } else {
              this.selectedNodeIds.add(node.id);
              this.selectedNodeId = node.id;
            }
            this.renderAll();
            this.stageEl.focus({ preventScroll: true });
            return;
          }
          const wasSelected = this.selectedNodeId === node.id && this.selectedNodeIds.size === 1;
          this.selectOnly(node.id);
          if (!this.isWholeMapVisible()) {
            this.panToNode(node.id);
          }
          if (wasSelected) {
            this.editingOutlineNodeId = node.id;
            this.renderOutline();
          } else {
            this.renderAll();
            this.stageEl.focus({ preventScroll: true });
          }
        };
        label.ondblclick = (e) => {
          e.stopPropagation();
          this.selectOnly(node.id);
          if (!this.isWholeMapVisible()) {
            this.panToNode(node.id);
          }
          this.editingOutlineNodeId = node.id;
          this.renderOutline();
        };
      }

      if (
        hiddenCount > 0 &&
        !isEditingThisOutline &&
        this.isShowBranchCounts() &&
        !node.style.hideCountBadge
      ) {
        const badgeBtn = row.createEl("button", {
          cls: `pn-outline-count-badge ${isPartialCollapse ? "is-partial" : ""}`,
          text: isPartialCollapse ? `+${hiddenCount}` : `${hiddenCount}`,
          attr: { type: "button" }
        });
        const hiddenOutlineList = isPartialCollapse
          ? node.children.filter((c) => !this.boxMap.has(c.id))
          : node.children;
        const outlinePreview = this.buildHiddenPreviewItems(hiddenOutlineList, outlineRingColor);
        this.attachTooltip(badgeBtn, {
          title: `${hiddenCount} hidden`,
          subtitle: "Click to expand",
          items: outlinePreview.items,
          moreCount: outlinePreview.moreCount
        });
        badgeBtn.setCssProps({
          "--pn-fold-color": outlineRingColor,
          "--pn-fold-fg": outlineCheckFg
        });
        badgeBtn.onpointerdown = (e) => e.stopPropagation();
        badgeBtn.onclick = (e) => {
          e.stopPropagation();
          if (box) {
            this.toggleBranchFold(box);
          }
        };
      }

      if (parent) {
        const visibleSiblings = getOutlineVisibleChildren(parent);
        const visibleIdx = visibleSiblings.findIndex((c) => c.id === node.id);
        const actions = row.createDiv({ cls: "pn-outline-actions" });
        actions.onpointerdown = (e) => e.stopPropagation();
        actions.onclick = (e) => e.stopPropagation();

        const bindOutlineAction = (
          btn: HTMLButtonElement,
          dir: "up" | "down" | "indent" | "outdent"
        ) => {
          btn.onpointerdown = (e) => {
            e.preventDefault();
            e.stopPropagation();
          };
          btn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.moveNodeInOutline(node.id, dir);
          };
        };

        const upBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "↑",
          attr: { type: "button" }
        });
        this.attachTooltip(upBtn, "Move up");
        upBtn.disabled = visibleIdx <= 0;
        bindOutlineAction(upBtn, "up");

        const downBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "↓",
          attr: { type: "button" }
        });
        this.attachTooltip(downBtn, "Move down");
        downBtn.disabled = visibleIdx < 0 || visibleIdx >= visibleSiblings.length - 1;
        bindOutlineAction(downBtn, "down");

        const outdentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "←",
          attr: { type: "button" }
        });
        this.attachTooltip(outdentBtn, "Outdent");
        outdentBtn.disabled = depth <= 1;
        bindOutlineAction(outdentBtn, "outdent");

        const indentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "→",
          attr: { type: "button" }
        });
        this.attachTooltip(indentBtn, "Indent");
        indentBtn.disabled = visibleIdx <= 0;
        bindOutlineAction(indentBtn, "indent");
      }

      if (canvasVisibleChildren.length > 0) {
        const childrenEl = branch.createDiv({
          cls: `pn-outline-children ${depth >= 1 ? "is-branch-colored" : ""}`
        });
        if (depth >= 1) {
          childrenEl.setCssProps({ "--pn-branch-color": branchColor });
        }
        node.children.forEach((child, idx) => {
          if (!this.boxMap.has(child.id)) return;
          const childInherited =
            depth === 0
              ? child.style.branchColor ||
                activeTheme.branchPalette[idx % activeTheme.branchPalette.length]
              : branchColor;
          renderItem(childrenEl, child, depth + 1, node, ownerRoot, childInherited);
        });
      }
    };

    this.doc.roots.forEach((root) => {
      renderItem(list, root, 0, null, root);
    });
  }

  private moveNodeInOutline(nodeId: string, dir: "up" | "down" | "indent" | "outdent"): void {
    const found = this.findNodeAndParent(nodeId);
    if (!found || !found.parent) return;
    const parent = found.parent;
    const idx = parent.children.findIndex((c) => c.id === nodeId);
    if (idx < 0) return;

    this.editingOutlineNodeId = null;
    const hideCompleted = this.isHideCompletedTasksForRoot(found.root);
    const isVisibleSibling = (c: MindNode) =>
      !hideCompleted || !isNodeHiddenByCompletedFilter(c, false, this.completingNodeIds);

    if (dir === "up") {
      let targetIdx = -1;
      for (let i = idx - 1; i >= 0; i--) {
        if (isVisibleSibling(parent.children[i])) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx < 0) return;
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        parent.children.splice(targetIdx, 0, item);
      });
    } else if (dir === "down") {
      let targetIdx = -1;
      for (let i = idx + 1; i < parent.children.length; i++) {
        if (isVisibleSibling(parent.children[i])) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx < 0) return;
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        parent.children.splice(targetIdx, 0, item);
      });
    } else if (dir === "indent") {
      let prevIdx = -1;
      for (let i = idx - 1; i >= 0; i--) {
        if (isVisibleSibling(parent.children[i])) {
          prevIdx = i;
          break;
        }
      }
      if (prevIdx < 0) return;
      const prevSibling = parent.children[prevIdx];
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        item.manualOffset = undefined;
        item.side = undefined;
        prevSibling.collapsed = false;
        prevSibling.children.push(item);
      });
    } else if (dir === "outdent") {
      const grand = this.findNodeAndParent(parent.id);
      if (!grand || !grand.parent) return;
      const pIdx = grand.parent.children.findIndex((c) => c.id === parent.id);
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        item.manualOffset = undefined;
        item.side = parent.side;
        grand.parent!.children.splice(pIdx + 1, 0, item);
      });
    }
  }

  private dropNodeInOutline(
    sourceId: string,
    targetId: string,
    pos: "before" | "after" | "inside"
  ): void {
    const src = this.findNodeAndParent(sourceId);
    const tgt = this.findNodeAndParent(targetId);
    if (!src || !tgt || !src.parent) return;
    if (this.isDescendant(sourceId, targetId)) return;

    this.commitChange(() => {
      src.parent!.children = src.parent!.children.filter((c) => c.id !== sourceId);
      src.node.manualOffset = undefined;

      if (pos === "inside" || !tgt.parent) {
        src.node.side = undefined;
        tgt.node.collapsed = false;
        tgt.node.children.push(src.node);
      } else {
        const tIdx = tgt.parent.children.findIndex((c) => c.id === targetId);
        src.node.side = tgt.node.side;
        const insertIdx = pos === "before" ? tIdx : tIdx + 1;
        tgt.parent.children.splice(insertIdx, 0, src.node);
      }
    });
  }

  // ==================== NODE SETTINGS (IN POPOVER) ====================

  private renderNodeSettingsInto(container: HTMLElement): void {
    const body = container.createDiv({ cls: "pn-pop-node-body" });
    const targets = this.getSelectedNodes();
    if (targets.length === 0) {
      body.createDiv({
        cls: "pn-inspector-empty",
        text: "Select one or more nodes on the canvas (or click Select All below) to edit shapes, colors, tags, and notes."
      });
      const selAll = body.createEl("button", {
        cls: "pn-small-btn",
        text: "Select All Nodes"
      });
      selAll.onclick = () => this.selectAllNodes();
      return;
    }

    const isMulti = targets.length > 1;
    const primaryNode = targets[0];
    const primaryBox = this.boxMap.get(primaryNode.id);

    if (isMulti) {
      body.createDiv({
        cls: "pn-multi-badge",
        text: `${targets.length} nodes selected — style changes apply to all`
      });
    }

    const openStickerIconModal = (modalTargets: MindNode[], fallbackColor: string) => {
      const first = modalTargets[0];
      const existing = first.style.sticker;
      const modal = new NodeIconModal(this.app, {
        nodeLabel: modalTargets.length > 1 ? `${modalTargets.length} Nodes` : first.text,
        branchColor: fallbackColor,
        initialType: existing?.type,
        initialValue: existing?.value,
        initialColor: existing?.type === "lucide" ? existing.color : undefined,
        onConfirm: (res) => {
          this.commitChange(() => {
            for (const n of modalTargets) {
              const targetStyle = n.style;
              if (!res) {
                targetStyle.sticker = undefined;
              } else {
                targetStyle.sticker = {
                  type: res.type,
                  value: res.value,
                  color: res.type === "lucide" ? res.color : undefined,
                  size: targetStyle.sticker?.size ?? (res.type === "emoji" ? 28 : 24),
                  position: targetStyle.sticker?.position ?? "above",
                  hideText: targetStyle.sticker?.hideText || undefined
                };
              }
            }
          });
        }
      });
      modal.open();
    };

    // ==================== PRIMARY NODE CONTROLS ====================
    const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const primaryIsRoot = primaryBox?.depth === 0;
    const fallbackBranch = primaryBox?.color || "#246fe0";
    const activeShape = !isMulti && primaryBox ? this.resolveShape(primaryBox) : null;
    const activeShapeDef = NODE_SHAPES.find((s) => s.id === activeShape);

    const addColorRow = (
      host: HTMLElement,
      label: string,
      currentColor: string | undefined,
      displayFallback: string,
      pickerInitial: string,
      onChange: (c: string | undefined) => void
    ) => {
      const row = host.createDiv({ cls: "pn-pop-row" });
      row.createSpan({ cls: "pn-pop-label", text: label });
      const ctrls = row.createDiv({ cls: "pn-color-row-ctrl" });
      if (currentColor) {
        const reset = ctrls.createEl("button", {
          cls: "pn-link-btn",
          text: "Reset",
          attr: { type: "button" }
        });
        reset.onclick = () => onChange(undefined);
      }
      const dot = ctrls.createEl("label", {
        cls: `pn-color-dot-btn ${currentColor ? "" : "is-auto"}`,
        attr: { title: `Change ${label}` }
      });
      dot.setCssStyles({ backgroundColor: currentColor || displayFallback });
      const picker = dot.createEl("input", {
        cls: "pn-color-overlay-input",
        attr: {
          type: "color",
          "aria-label": `Change ${label}`
        }
      });
      const seed = currentColor || pickerInitial;
      picker.value = /^#[0-9a-f]{6}$/i.test(seed) ? seed : "#246fe0";
      picker.onchange = () => onChange(picker.value);
    };

    // 1. Shape dropdown row
    const shapeRow = body.createDiv({ cls: "pn-pop-row pn-layout-row" });
    shapeRow.createSpan({ cls: "pn-pop-label", text: "Shape" });
    const shapeBtn = shapeRow.createEl("button", {
      cls: `pn-layout-dropdown-btn ${this.shapeDropdownOpen ? "is-open" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": this.shapeDropdownOpen ? "true" : "false",
        title: "Choose node shape"
      }
    });
    const shapeBtnMain = shapeBtn.createSpan({ cls: "pn-layout-btn-main" });
    const shapeIcoWrap = shapeBtnMain.createSpan({ cls: "pn-shape-btn-ico" });
    appendShapePreviewSvg(shapeIcoWrap, activeShape ?? "rounded");
    shapeBtnMain.createSpan({
      cls: "pn-layout-btn-lbl",
      text: activeShapeDef?.label ?? "Mixed"
    });
    const shapeChev = shapeBtn.createSpan({ cls: "pn-layout-btn-chev" });
    setIcon(shapeChev, "chevron-down");
    shapeBtn.onclick = (e) => {
      e.stopPropagation();
      this.shapeDropdownOpen = !this.shapeDropdownOpen;
      this.renderViewPopover();
    };

    if (this.shapeDropdownOpen) {
      const shapePanel = body.createDiv({ cls: "pn-layout-picker-panel" });
      const shapeGrid = shapePanel.createDiv({ cls: "pn-shape-grid" });
      for (const s of NODE_SHAPES) {
        const btn = shapeGrid.createEl("button", {
          cls: `pn-shape-btn ${activeShape === s.id ? "is-active" : ""}`,
          attr: { type: "button", title: s.label, "aria-label": s.label }
        });
        appendShapePreviewSvg(btn, s.id);
        btn.onclick = () => {
          this.shapeDropdownOpen = false;
          this.commitChange(() => {
            for (const n of targets) {
              const targetStyle = n.style;
              targetStyle.shape = s.id;
            }
          });
        };
      }
    }

    // 2. Icon / Emoji dropdown row
    const primarySticker = !isMulti ? primaryNode.style.sticker : undefined;
    const anyHasSticker = targets.some((n) => Boolean(n.style.sticker?.value));
    const stickerRow = body.createDiv({ cls: "pn-pop-row pn-layout-row" });
    stickerRow.createSpan({ cls: "pn-pop-label", text: "Icon / Emoji" });
    const stickerBtn = stickerRow.createEl("button", {
      cls: `pn-layout-dropdown-btn ${anyHasSticker && this.stickerDropdownOpen ? "is-open" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": anyHasSticker && this.stickerDropdownOpen ? "true" : "false",
        title: anyHasSticker ? "Edit sticker size, position, or icon" : "Choose a Lucide icon or emoji"
      }
    });
    const stickerBtnMain = stickerBtn.createSpan({ cls: "pn-layout-btn-main" });
    if (primarySticker?.type === "lucide") {
      const icoWrap = stickerBtnMain.createSpan({ cls: "pn-layout-btn-ico" });
      icoWrap.setCssStyles({ color: primarySticker.color || fallbackBranch });
      setIcon(icoWrap, primarySticker.value);
      stickerBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: primarySticker.value });
    } else if (primarySticker?.type === "emoji") {
      stickerBtnMain.createSpan({ cls: "pn-sticker-btn-emoji", text: primarySticker.value });
      stickerBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: "Emoji" });
    } else if (anyHasSticker) {
      stickerBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: "Mixed" });
    } else {
      const noneIco = stickerBtnMain.createSpan({ cls: "pn-layout-btn-ico" });
      setIcon(noneIco, "palette");
      stickerBtnMain.createSpan({ cls: "pn-layout-btn-lbl", text: "None" });
    }
    const stickerChev = stickerBtn.createSpan({ cls: "pn-layout-btn-chev" });
    setIcon(stickerChev, anyHasSticker ? "chevron-down" : "chevron-right");
    stickerBtn.onclick = (e) => {
      e.stopPropagation();
      if (!anyHasSticker) {
        openStickerIconModal(targets, fallbackBranch);
      } else {
        this.stickerDropdownOpen = !this.stickerDropdownOpen;
        this.renderViewPopover();
      }
    };

    if (anyHasSticker && this.stickerDropdownOpen) {
      const stickerPanel = body.createDiv({
        cls: "pn-layout-picker-panel pn-sticker-tray"
      });

      const curStickerSize =
        primarySticker?.size ?? (primarySticker?.type === "emoji" ? 28 : 24);
      const sizeRow = stickerPanel.createDiv({ cls: "pn-pop-row" });
      const sizeLbl = sizeRow.createSpan({
        cls: "pn-pop-label pn-tabular-nums",
        text: `Size (${Math.round(curStickerSize)}px)`
      });
      const sizeSlider = sizeRow.createEl("input", {
        type: "range",
        cls: "pn-sticker-slider",
        attr: { min: "16", max: "76", step: "2", value: String(Math.round(curStickerSize)) }
      });
      sizeSlider.onpointerdown = (e) => e.stopPropagation();
      sizeSlider.oninput = () => {
        sizeLbl.setText(`Size (${sizeSlider.value}px)`);
      };
      sizeSlider.onchange = () => {
        const nextSize = Number(sizeSlider.value);
        this.commitChange(() => {
          for (const n of targets) {
            const targetStyle = n.style;
            const targetSticker = targetStyle.sticker;
            if (targetSticker) {
              targetSticker.size = nextSize;
              if (targetSticker.hideText) {
                targetStyle.customWidth = undefined;
                targetStyle.customHeight = undefined;
              }
            }
          }
        });
      };

      const curPos: StickerPosition = primarySticker?.position ?? "above";
      const posRow = stickerPanel.createDiv({ cls: "pn-pop-row is-stacked" });
      posRow.createSpan({ cls: "pn-pop-label", text: "Position" });
      const posSeg = posRow.createDiv({ cls: "pn-depth-seg is-full-grid" });
      for (const [val, label] of [
        ["above", "Top"],
        ["left", "Left"],
        ["right", "Right"],
        ["below", "Bottom"]
      ] as Array<[StickerPosition, string]>) {
        const b = posSeg.createEl("button", {
          cls: `pn-depth-btn ${curPos === val ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" }
        });
        b.onclick = () => {
          this.commitChange(() => {
            for (const n of targets) {
              const targetSticker = n.style.sticker;
              if (targetSticker) targetSticker.position = val;
            }
          });
        };
      }

      const allHideText = targets
        .filter((n) => Boolean(n.style.sticker))
        .every((n) => Boolean(n.style.sticker?.hideText));
      const hideTextRow = stickerPanel.createDiv({ cls: "pn-pop-row" });
      hideTextRow.createSpan({
        cls: "pn-pop-label",
        text: "Hide Text (Icon Only)",
        attr: { title: "Hide node text on the canvas while keeping Markdown and Outline text intact" }
      });
      const hideTextSw = hideTextRow.createEl("button", {
        cls: `pn-pop-switch ${allHideText ? "is-on" : ""}`,
        attr: {
          type: "button",
          role: "switch",
          "aria-checked": String(allHideText),
          title: "Hide node text on the canvas (icon-only mode)"
        }
      });
      hideTextSw.onclick = () => {
        this.commitChange(() => {
          const nextHide = !allHideText;
          for (const n of targets) {
            const targetSticker = n.style.sticker;
            if (targetSticker) {
              targetSticker.hideText = nextHide || undefined;
            }
          }
        });
      };

      const trayActions = stickerPanel.createDiv({ cls: "pn-sticker-tray-actions" });
      const changeBtn = trayActions.createEl("button", {
        cls: "pn-pop-footer-pill-btn",
        attr: { type: "button", title: "Choose a Different Icon or Emoji" }
      });
      const changeIco = changeBtn.createSpan({ cls: "pn-pop-act-ico" });
      setIcon(changeIco, "palette");
      changeBtn.createSpan({ text: "Change Icon" });
      changeBtn.onclick = () => openStickerIconModal(targets, fallbackBranch);

      const rmBtn = trayActions.createEl("button", {
        cls: "pn-pop-footer-pill-btn is-danger",
        attr: { type: "button", title: "Remove Icon from Node" }
      });
      const rmIco = rmBtn.createSpan({ cls: "pn-pop-act-ico" });
      setIcon(rmIco, "trash-2");
      rmBtn.createSpan({ text: "Remove" });
      rmBtn.onclick = () => {
        this.stickerDropdownOpen = false;
        this.commitChange(() => {
          for (const n of targets) {
            const targetStyle = n.style;
            targetStyle.sticker = undefined;
          }
        });
      };
    }

    if (isMulti) {
      const matchSizeRow = body.createDiv({ cls: "pn-pop-row is-stacked" });
      matchSizeRow.createSpan({
        cls: "pn-pop-label",
        text: "Match Size",
        attr: { title: "Match dimensions of selected nodes only (children unchanged)" }
      });
      const matchSizeSeg = matchSizeRow.createDiv({ cls: "pn-depth-seg is-full-grid" });
      for (const [mode, label, tip] of [
        ["largest", "Largest", "Match largest selected node"],
        ["smallest", "Smallest", "Match smallest selected node"],
        ["width", "Width", "Match widest selected node"],
        ["reset", "Reset", "Reset selected nodes to auto size"]
      ] as Array<["largest" | "smallest" | "width" | "reset", string, string]>) {
        const b = matchSizeSeg.createEl("button", {
          cls: "pn-depth-btn",
          text: label,
          attr: { type: "button", title: tip }
        });
        b.onclick = () => this.matchSelectedNodeSizes(targets, mode);
      }
    }

    // 3. Branch Color & Fill
    addColorRow(
      body,
      "Branch Color",
      !isMulti ? primaryNode.style.branchColor : undefined,
      fallbackBranch,
      fallbackBranch,
      (c) => {
        this.commitChange(() => {
          for (const n of targets) {
            const targetStyle = n.style;
            targetStyle.branchColor = c;
          }
        });
      }
    );

    const resolveNodeFillMode = (n: MindNode, depth: number): NodeFillMode =>
      n.style.fillMode ?? (n.style.fillColor || depth === 0 ? "solid" : "none");
    const activeFillMode: NodeFillMode | null = !isMulti
      ? resolveNodeFillMode(primaryNode, primaryBox?.depth ?? 1)
      : (() => {
          const modes = new Set(
            targets.map((n) => resolveNodeFillMode(n, this.boxMap.get(n.id)?.depth ?? 1))
          );
          return modes.size === 1 ? Array.from(modes)[0] : null;
        })();

    const fillRow = body.createDiv({ cls: "pn-pop-row" });
    fillRow.createSpan({ cls: "pn-pop-label", text: "Fill" });
    const fillCtrls = fillRow.createDiv({ cls: "pn-color-row-ctrl" });

    const fillSeg = fillCtrls.createDiv({ cls: "pn-depth-seg" });
    for (const [val, label] of [
      ["none", "None"],
      ["soft", "Soft"],
      ["solid", "Solid"]
    ] as Array<[NodeFillMode, string]>) {
      const b = fillSeg.createEl("button", {
        cls: `pn-depth-btn ${activeFillMode === val ? "is-active" : ""}`,
        text: label,
        attr: { type: "button" }
      });
      b.onclick = () => {
        this.commitChange(() => {
          for (const n of targets) {
            const targetStyle = n.style;
            targetStyle.fillMode = val;
            if (val === "none") {
              targetStyle.fillColor = undefined;
            }
          }
        });
      };
    }

    const effectiveFillDotColor =
      !isMulti && primaryNode.style.fillColor
        ? primaryNode.style.fillColor
        : activeFillMode === "none"
          ? activeTheme.nodeFill
          : primaryIsRoot
            ? activeTheme.rootFill
            : fallbackBranch;
    const fillDot = fillCtrls.createEl("label", {
      cls: `pn-color-dot-btn ${activeFillMode === "none" ? "is-auto" : ""}`,
      attr: { title: "Pick custom fill color" }
    });
    fillDot.setCssStyles({ backgroundColor: effectiveFillDotColor });
    const fillPicker = fillDot.createEl("input", {
      cls: "pn-color-overlay-input",
      attr: {
        type: "color",
        "aria-label": "Pick custom fill color"
      }
    });
    const fillSeed =
      (!isMulti && primaryNode.style.fillColor) ||
      (primaryIsRoot ? activeTheme.rootFill : fallbackBranch);
    fillPicker.value = /^#[0-9a-f]{6}$/i.test(fillSeed) ? fillSeed : "#246fe0";
    fillPicker.onchange = () => {
      const picked = fillPicker.value;
      this.commitChange(() => {
        for (const n of targets) {
          const targetStyle = n.style;
          targetStyle.fillColor = picked;
          if (!targetStyle.fillMode || targetStyle.fillMode === "none") {
            targetStyle.fillMode = "solid";
          }
        }
      });
    };

    // 4. Task Checkbox toggle (non-root nodes only; roots are Markdown H1 headings)
    const taskableTargets = targets.filter((n) =>
      Boolean(this.findNodeAndParent(n.id)?.parent)
    );
    if (taskableTargets.length > 0) {
      const allTasks = taskableTargets.every((n) => n.isTask);
      const taskRow = body.createDiv({ cls: "pn-pop-row" });
      taskRow.createSpan({
        cls: "pn-pop-label",
        text: "Task Checkbox",
        attr: { title: "Convert node to a checkable Markdown task" }
      });
      const taskSw = taskRow.createEl("button", {
        cls: `pn-pop-switch ${allTasks ? "is-on" : ""}`,
        attr: {
          type: "button",
          role: "switch",
          "aria-checked": String(allTasks),
          title: "Convert node to a checkable Markdown task"
        }
      });
      taskSw.onclick = () => {
        this.commitChange(() => {
          const nextVal = !allTasks;
          for (const n of taskableTargets) {
            n.isTask = nextVal || undefined;
            if (nextVal) {
              n.origin = "list";
              n.headingLevel = undefined;
            } else {
              n.taskChecked = undefined;
            }
          }
        });
      };
    }

    // 5. Node Note (single node)
    const foundSingle = !isMulti ? this.findNodeAndParent(primaryNode.id) : null;
    const parentSingle = foundSingle?.parent ?? null;
    if (!isMulti) {
      const noteSection = body.createDiv({ cls: "pn-insp-section" });
      noteSection.createDiv({ cls: "pn-insp-label", text: "Node Note" });
      const noteArea = noteSection.createEl("textarea", {
        cls: "pn-insp-textarea",
        placeholder: "Add details or context (saved in Markdown)..."
      });
      noteArea.value = primaryNode.note ?? "";
      noteArea.onchange = () => {
        this.commitChange(() => {
          primaryNode.note = noteArea.value.trim() || undefined;
        });
      };
    }

    // ==================== FOOTER BAR + GEAR TOGGLE ====================
    body.createDiv({ cls: "pn-pop-divider" });
    const nodeFooter = body.createDiv({ cls: "pn-pop-footer-bar" });
    const nodeFooterLeft = nodeFooter.createDiv({ cls: "pn-pop-footer-left" });

    if (!isMulti && parentSingle) {
      const detachBtn = nodeFooterLeft.createEl("button", {
        cls: "pn-pop-footer-pill-btn",
        attr: { type: "button", title: "Detach as Floating Root" }
      });
      const detIco = detachBtn.createSpan({ cls: "pn-pop-act-ico" });
      setIcon(detIco, "unlink");
      detachBtn.createSpan({ text: "Detach" });
      detachBtn.onclick = () => this.detachNodeAsRoot(primaryNode.id);
    }

    const canDelete = isMulti
      ? targets.some((n) => Boolean(this.findNodeAndParent(n.id)?.parent) || this.doc.roots.length > 1)
      : Boolean(parentSingle || this.doc.roots.length > 1);
    if (canDelete) {
      const delBtn = nodeFooterLeft.createEl("button", {
        cls: "pn-pop-footer-pill-btn is-danger",
        attr: { type: "button", title: isMulti ? "Delete Selected Nodes" : "Delete Node" }
      });
      const delIco = delBtn.createSpan({ cls: "pn-pop-act-ico" });
      setIcon(delIco, "trash-2");
      delBtn.createSpan({ text: "Delete" });
      delBtn.onclick = () => this.deleteSelectedNodes();
    } else if (!isMulti) {
      nodeFooterLeft.createSpan({ cls: "pn-pop-footer-meta", text: "Root Node" });
    }

    const nodeGearBtn = nodeFooter.createEl("button", {
      cls: `pn-pop-gear-btn ${this.nodeAdvancedOpen ? "is-active" : ""}`,
      attr: {
        type: "button",
        "aria-expanded": String(this.nodeAdvancedOpen)
      }
    });
    this.attachTooltip(nodeGearBtn, "Advanced node settings");
    setIcon(nodeGearBtn, "more-horizontal");
    nodeGearBtn.onclick = (e) => {
      e.stopPropagation();
      this.nodeAdvancedOpen = !this.nodeAdvancedOpen;
      this.renderViewPopover();
    };

    // ==================== SLIDE-OUT ADVANCED NODE DRAWER ====================
    if (this.nodeAdvancedOpen) {
      const drawer = body.createDiv({ cls: "pn-pop-advanced-drawer" });

      const effectiveTextDisplay =
        !isMulti && activeFillMode === "solid"
          ? this.getAutoContrastTextColor(
              primaryNode.style.fillColor || (primaryIsRoot ? activeTheme.rootFill : fallbackBranch)
            )
          : activeTheme.nodeText;
      addColorRow(
        drawer,
        "Text Color",
        !isMulti ? primaryNode.style.textColor : undefined,
        effectiveTextDisplay,
        effectiveTextDisplay,
        (c) => {
          this.commitChange(() => {
            for (const n of targets) {
              const targetStyle = n.style;
              targetStyle.textColor = c;
            }
          });
        }
      );

      // Branch Line Style
      const lineRow = drawer.createDiv({ cls: "pn-pop-row is-stacked" });
      lineRow.createSpan({ cls: "pn-pop-label", text: "Branch Line" });
      const seg = lineRow.createDiv({ cls: "pn-depth-seg is-full-grid is-3-col" });
      const curLine = !isMulti ? primaryNode.style.lineStyle ?? this.doc.defaultLineStyle : null;
      for (const [val, label] of [
        ["tapered", "Tapered"],
        ["uniform", "Uniform"],
        ["dashed", "Dashed"]
      ] as Array<[BranchLineStyle, string]>) {
        const b = seg.createEl("button", {
          cls: `pn-depth-btn ${curLine === val ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" }
        });
        b.onclick = () => {
          this.commitChange(() => {
            for (const n of targets) {
              const targetStyle = n.style;
              targetStyle.lineStyle = val;
            }
          });
        };
      }

      const addAdvSwitch = (
        label: string,
        title: string,
        checked: boolean,
        onToggle: () => void
      ) => {
        const row = drawer.createDiv({ cls: "pn-pop-row" });
        row.createSpan({ cls: "pn-pop-label", text: label, attr: { title } });
        const sw = row.createEl("button", {
          cls: `pn-pop-switch ${checked ? "is-on" : ""}`,
          attr: { type: "button", role: "switch", "aria-checked": String(checked), title }
        });
        sw.onclick = onToggle;
      };

      const borderRow = drawer.createDiv({ cls: "pn-pop-row is-stacked" });
      borderRow.createSpan({ cls: "pn-pop-label", text: "Border" });
      const borderSeg = borderRow.createDiv({ cls: "pn-depth-seg is-full-grid" });
      type NodeBorderChoice = "off" | BorderWeight;
      const resolveNodeBorderChoice = (n: MindNode): NodeBorderChoice =>
        n.style.hideBorder ? "off" : n.style.borderWeight ?? this.doc.borderWeight ?? "normal";
      const curNodeBorder: NodeBorderChoice | null = !isMulti
        ? resolveNodeBorderChoice(primaryNode)
        : (() => {
            const vals = new Set(targets.map(resolveNodeBorderChoice));
            return vals.size === 1 ? Array.from(vals)[0] : null;
          })();
      const nodeBorderChoices: Array<[NodeBorderChoice, string]> = [
        ["off", "Off"],
        ["thin", "Thin"],
        ["normal", "Normal"],
        ["bold", "Bold"]
      ];
      for (const [val, label] of nodeBorderChoices) {
        const b = borderSeg.createEl("button", {
          cls: `pn-depth-btn ${curNodeBorder === val ? "is-active" : ""}`,
          text: label,
          attr: { type: "button" }
        });
        b.onclick = () => {
          this.commitChange(() => {
            for (const n of targets) {
              const targetStyle = n.style;
              if (val === "off") {
                targetStyle.hideBorder = true;
                targetStyle.borderWeight = undefined;
              } else {
                targetStyle.hideBorder = undefined;
                const mapDefault: BorderWeight = this.doc.borderWeight ?? "normal";
                targetStyle.borderWeight = val === mapDefault ? undefined : val;
              }
            }
          });
          this.renderViewPopover();
        };
      }

      const hasHalo = targets.every((n) => n.style.halo);
      addAdvSwitch(
        "Halo Ring",
        "Highlight key nodes with a soft concentric outer ring",
        hasHalo,
        () => {
          this.commitChange(() => {
            const nextHalo = !hasHalo;
            for (const n of targets) {
              const targetStyle = n.style;
              targetStyle.halo = nextHalo || undefined;
            }
          });
        }
      );

      const indicatorTargets = targets.filter(
        (n) => this.getDescendantTaskStats(n).total > 0 || Boolean(n.isTask)
      );
      if (indicatorTargets.length > 0) {
        const allProgress = indicatorTargets.every(
          (n) => this.getDescendantTaskStats(n).total > 0
        );
        const allLeafTask = indicatorTargets.every(
          (n) => this.getDescendantTaskStats(n).total === 0 && Boolean(n.isTask)
        );
        const indicatorLabel = allProgress
          ? "Progress Indicator"
          : allLeafTask
            ? "Task Indicator"
            : "Task Indicators";
        const indicatorTooltip = allProgress
          ? "Show or hide the task progress ring on this node"
          : allLeafTask
            ? "Show or hide the task checkbox on this node"
            : "Show or hide task checkboxes and progress rings on selected nodes";
        const showTaskIndicator = !indicatorTargets.every((n) =>
          Boolean(n.style.hideTaskIndicator)
        );
        addAdvSwitch(indicatorLabel, indicatorTooltip, showTaskIndicator, () => {
          this.commitChange(() => {
            const nextHide = showTaskIndicator;
            for (const n of indicatorTargets) {
              const targetStyle = n.style;
              targetStyle.hideTaskIndicator = nextHide || undefined;
            }
          });
        });

        const taskTargetRoots: MindNode[] = [];
        const seenRootIds = new Set<string>();
        for (const n of indicatorTargets) {
          const r = this.findNodeAndParent(n.id)?.root;
          if (r && !seenRootIds.has(r.id)) {
            seenRootIds.add(r.id);
            taskTargetRoots.push(r);
          }
        }
        if (taskTargetRoots.length > 0) {
          const showingCompleted = !taskTargetRoots.every((r) =>
            this.isHideCompletedTasksForRoot(r)
          );
          addAdvSwitch(
            "Show Completed Tasks",
            "When off, completed tasks under this root fade out and stay hidden",
            showingCompleted,
            () => {
              this.commitChange(() => {
                const nextHide = showingCompleted;
                for (const r of taskTargetRoots) {
                  r.hideCompletedTasks = nextHide;
                }
              });
              if (this.viewPopoverOpen) this.renderViewPopover();
            }
          );
        }
      }

      const countTargets = targets.filter((n) => n.children.length > 0);
      if (countTargets.length > 0) {
        const showCountBadge = !countTargets.every((n) => Boolean(n.style.hideCountBadge));
        addAdvSwitch(
          "Collapsed Counter",
          "Show the collapsed child count badge at rest, or reveal only on hover",
          showCountBadge,
          () => {
            this.commitChange(() => {
              const nextHide = showCountBadge;
              for (const n of countTargets) {
                const targetStyle = n.style;
                targetStyle.hideCountBadge = nextHide || undefined;
              }
            });
          }
        );
      }

      if (!isMulti) {
        if (parentSingle) {
          const edgeSection = drawer.createDiv({ cls: "pn-insp-section" });
          edgeSection.createDiv({ cls: "pn-insp-label", text: "Branch Label" });
          const edgeInput = edgeSection.createEl("input", {
            type: "text",
            cls: "pn-insp-input",
            placeholder: "e.g. Yes, No, Next"
          });
          edgeInput.value = primaryNode.edgeLabel ?? "";
          edgeInput.onchange = () => {
            const trimmed = edgeInput.value.trim();
            this.commitChange(() => {
              primaryNode.edgeLabel = trimmed.length > 0 ? trimmed : undefined;
            });
          };
        }

        const tagSection = drawer.createDiv({ cls: "pn-insp-section" });
        tagSection.createDiv({ cls: "pn-insp-label", text: "Visual Tags (comma-separated)" });
        const tagInput = tagSection.createEl("input", {
          type: "text",
          cls: "pn-insp-input",
          placeholder: "e.g. Priority, Q2, Idea"
        });
        tagInput.value = (primaryNode.visualTags ?? []).join(", ");
        tagInput.onchange = () => {
          const parsed = tagInput.value
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          this.commitChange(() => {
            primaryNode.visualTags = parsed.length > 0 ? parsed : undefined;
          });
        };

        const nodeConns = this.doc.connections.filter(
          (c) => c.fromKey === primaryNode.metaKey || c.toKey === primaryNode.metaKey
        );
        if (nodeConns.length > 0) {
          const connSection = drawer.createDiv({ cls: "pn-insp-section" });
          connSection.createDiv({ cls: "pn-insp-label", text: "Connections" });
          for (const conn of nodeConns) {
            const cRow = connSection.createDiv({ cls: "pn-conn-row" });
            const lblInput = cRow.createEl("input", {
              type: "text",
              cls: "pn-insp-input",
              placeholder: "Connection label"
            });
            lblInput.value = conn.label ?? "";
            lblInput.onchange = () => {
              this.commitChange(() => {
                conn.label = lblInput.value.trim() || undefined;
              });
            };
            const delBtn = cRow.createEl("button", { cls: "pn-small-btn is-danger", text: "×" });
            delBtn.onclick = () => {
              this.commitChange(() => {
                this.doc.connections = this.doc.connections.filter((x) => x.id !== conn.id);
              });
            };
          }
        }

        if (primaryNode.manualOffset) {
          const resetPos = drawer.createEl("button", {
            cls: "pn-small-btn",
            text: "Reset Node Position"
          });
          resetPos.onclick = () => {
            this.commitChange(() => {
              primaryNode.manualOffset = undefined;
            });
          };
        }

        if (primaryNode.style.customWidth || primaryNode.style.customHeight) {
          const resetSize = drawer.createEl("button", {
            cls: "pn-small-btn",
            text: "Reset Node Size"
          });
          resetSize.onclick = () => {
            this.commitChange(() => {
              const targetStyle = primaryNode.style;
              targetStyle.customWidth = undefined;
              targetStyle.customHeight = undefined;
            });
          };
        }
      } else {
        const resetAllPos = drawer.createEl("button", {
          cls: "pn-small-btn",
          text: "Reset Selected Positions"
        });
        resetAllPos.onclick = () => {
          this.commitChange(() => {
            for (const n of targets) n.manualOffset = undefined;
          });
        };
      }
    }
  }

  // ==================== AI INTEGRATION ====================

  public openKickstartBar(focus = true): void {
    if (!isDesktopAiAvailable()) {
      new Notice("Pure Node AI is available on desktop.");
      return;
    }
    this.aiSelectedSkillId = "kickstart";
    this.openAiBar(focus);
  }

  private openAiBar(focus = true, nodeId?: string): void {
    if (!isDesktopAiAvailable()) return;
    if (nodeId) {
      this.selectOnly(nodeId);
    }
    this.aiBarOpen = true;
    this.aiBarDismissed = false;
    this.renderAiBar();
    this.renderFloatingActions();
    if (focus) {
      window.requestAnimationFrame(() => {
        const inp = this.aiBarEl?.querySelector<HTMLInputElement>("input.pn-ai-bar-input");
        inp?.focus();
      });
    }
  }

  private isMapBlankForKickstart(): boolean {
    return this.doc.roots.length === 1 && this.doc.roots[0].children.length === 0;
  }

  private getAllAiSkills() {
    const saved = this.plugin.settings.aiSkills;
    if (saved && saved.length > 0) {
      const hasKickstart = saved.some((s) => s.id === "kickstart");
      return hasKickstart ? saved : [MIND_MAP_AI_SKILLS[0], ...saved];
    }
    return MIND_MAP_AI_SKILLS;
  }

  private applyAiResultToNode(
    targetNode: MindNode,
    result: AiPromptResult,
    isKickstart: boolean
  ): void {
    const toMindNode = (
      draft: AiNodeDraft,
      parentOrigin: "heading" | "list",
      parentLevel?: number
    ): MindNode => {
      const isHeading = !draft.isTask && parentOrigin === "heading" && (parentLevel ?? 1) < 2;
      return {
        id: createNodeId(),
        metaKey: "",
        text: draft.text,
        note: draft.note,
        origin: isHeading ? "heading" : "list",
        headingLevel: isHeading ? 2 : undefined,
        isTask: draft.isTask || undefined,
        taskChecked: draft.isTask ? false : undefined,
        style: draft.icon
          ? {
              sticker: {
                type: "lucide",
                value: draft.icon,
                size: 22,
                position: "left"
              }
            }
          : {},
        children: (draft.children ?? []).map((c) => toMindNode(c, "list"))
      };
    };

    this.commitChange(() => {
      if (isKickstart && result.rootTitle) {
        targetNode.text = result.rootTitle;
      }
      if (isKickstart && result.rootIcon) {
        const targetStyle = targetNode.style;
        targetStyle.sticker = {
          type: "lucide",
          value: result.rootIcon,
          size: 28,
          position: "above"
        };
      }
      if (result.note) {
        targetNode.note = targetNode.note ? `${targetNode.note}\n\n${result.note}` : result.note;
      }
      if (result.nodes.length > 0) {
        targetNode.collapsed = false;
        for (const draft of result.nodes) {
          targetNode.children.push(
            toMindNode(draft, targetNode.origin, targetNode.headingLevel)
          );
        }
      }
    });
    if (isKickstart) {
      this.zoomToFit();
    }
  }

  private async runAiInBackground(
    targetNode: MindNode,
    instruction: string,
    mode: "expand" | "kickstart",
    statusLabel: string
  ): Promise<void> {
    if (!isAiEnabled(this.plugin.settings)) {
      new Notice("Add your AI API key in Settings → Pure Node to use AI.");
      return;
    }
    const seq = ++this.aiRequestSeq;
    this.aiRunning = { seq, label: statusLabel };
    this.renderAiBar();
    this.renderFloatingActions();

    try {
      const result = await runMindMapAiPrompt(
        this.plugin.settings,
        instruction,
        targetNode,
        this.doc.roots,
        { mode, includeStickers: this.aiIncludeStickers }
      );
      if (this.aiRequestSeq !== seq) return;
      this.aiRunning = null;
      if (result.nodes.length === 0 && !result.note && !result.rootTitle) {
        new Notice("AI returned no changes. Try rephrasing your prompt.");
      } else {
        this.applyAiResultToNode(targetNode, result, mode === "kickstart");
        this.aiDraftPrompt = "";
        if (mode === "kickstart") {
          this.aiBarOpen = false;
        }
      }
    } catch (err) {
      if (this.aiRequestSeq !== seq) return;
      this.aiRunning = null;
      new Notice(err instanceof Error ? err.message : String(err));
    } finally {
      if (this.aiRequestSeq === seq) {
        this.aiRunning = null;
        this.renderAiBar();
        this.renderFloatingActions();
      }
    }
  }

  private renderAiBar(): void {
    if (!this.aiBarEl) return;
    if (!isDesktopAiAvailable()) {
      this.aiBarEl.addClass("pn-hidden");
      this.aiBarEl.empty();
      return;
    }

    // 1. Non-blocking Generating Pill
    if (this.aiRunning) {
      this.aiBarEl.removeClass("pn-hidden");
      this.aiBarEl.empty();
      const pill = this.aiBarEl.createDiv({ cls: "pn-ai-gen-pill" });
      pill.createSpan({ cls: "pn-ai-spinner" });
      pill.createSpan({
        cls: "pn-ai-gen-label",
        text: `Generating ${this.aiRunning.label}…`
      });
      const cancelBtn = pill.createEl("button", {
        cls: "pn-ai-gen-cancel",
        text: "Cancel",
        attr: { type: "button" }
      });
      cancelBtn.onclick = (e) => {
        e.stopPropagation();
        this.aiRequestSeq += 1;
        this.aiRunning = null;
        this.renderAiBar();
        this.renderFloatingActions();
      };
      return;
    }

    const autoShowBlank =
      this.isMapBlankForKickstart() && !this.aiBarDismissed && !this.editingNodeId;
    if (!this.aiBarOpen && !autoShowBlank) {
      this.aiBarEl.addClass("pn-hidden");
      this.aiBarEl.empty();
      return;
    }

    const targetId = this.selectedNodeId ?? this.doc.roots[0]?.id;
    const found = targetId ? this.findNodeAndParent(targetId) : null;
    const targetNode = found?.node ?? this.doc.roots[0];
    if (!targetNode) {
      this.aiBarEl.addClass("pn-hidden");
      return;
    }

    const isBlank = this.isMapBlankForKickstart();
    const isKickstart =
      this.aiSelectedSkillId === "kickstart" || (isBlank && !this.aiSelectedSkillId);
    const activeSkill = this.getAllAiSkills().find((s) => s.id === this.aiSelectedSkillId);

    this.aiBarEl.removeClass("pn-hidden");
    const prevFocused =
      Boolean(document.activeElement?.instanceOf(HTMLInputElement)) &&
      this.aiBarEl.contains(document.activeElement);
    this.aiBarEl.empty();

    const bar = this.aiBarEl.createDiv({ cls: "pn-ai-bar" });

    // Top row: sparkles + frameless input + submit arrow button
    const topRow = bar.createDiv({ cls: "pn-ai-bar-top" });
    const leadIco = topRow.createSpan({ cls: "pn-ai-bar-lead-ico" });
    setIcon(leadIco, "sparkles");

    const cleanTargetName = targetNode.text.replace(/\*\*/g, "").trim() || "Topic";
    const placeholder = isKickstart
      ? "Kickstart a mind map about…"
      : activeSkill
        ? "Add optional context or press Enter…"
        : `Ask AI about "${cleanTargetName}"…`;

    const input = topRow.createEl("input", {
      type: "text",
      cls: "pn-ai-bar-input",
      placeholder
    });
    input.value = this.aiDraftPrompt;
    input.oninput = () => {
      this.aiDraftPrompt = input.value;
    };

    const submit = () => {
      const typed = input.value.trim();
      let instruction = typed;
      if (activeSkill && activeSkill.id !== "kickstart") {
        instruction = typed ? `${activeSkill.prompt}\nAdditional context: ${typed}` : activeSkill.prompt;
      } else if (isKickstart && !typed) {
        instruction = cleanTargetName;
      }
      if (!instruction) {
        input.focus();
        return;
      }
      const mode: "expand" | "kickstart" = isKickstart ? "kickstart" : "expand";
      const label = isKickstart
        ? `map for "${(typed || cleanTargetName).slice(0, 28)}"`
        : `ideas for "${cleanTargetName.slice(0, 28)}"`;
      void this.runAiInBackground(targetNode, instruction, mode, label);
    };

    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.aiBarOpen = false;
        this.aiBarDismissed = true;
        this.renderAiBar();
        this.renderFloatingActions();
      }
    };

    const sendBtn = topRow.createEl("button", {
      cls: "pn-ai-bar-send",
      attr: { type: "button" }
    });
    setIcon(sendBtn, "arrow-up");
    this.attachTooltip(sendBtn, { title: "Generate", subtitle: "Enter" });
    sendBtn.onclick = (e) => {
      e.stopPropagation();
      submit();
    };

    // Bottom utility row: Target + Skill dropdown + Icons toggle | Model + Close
    const metaRow = bar.createDiv({ cls: "pn-ai-bar-meta" });
    const metaLeft = metaRow.createDiv({ cls: "pn-ai-bar-meta-group" });

    metaLeft.createSpan({
      cls: "pn-ai-bar-target",
      text: isKickstart ? "New Map" : cleanTargetName
    });

    const skillSel = metaLeft.createEl("select", { cls: "pn-ai-bar-select" });
    skillSel.createEl("option", { value: "", text: isBlank ? "Kickstart Map" : "Custom Prompt" });
    for (const sk of this.getAllAiSkills()) {
      skillSel.createEl("option", { value: sk.id, text: sk.label });
    }
    skillSel.value = this.aiSelectedSkillId;
    skillSel.onchange = () => {
      this.aiSelectedSkillId = skillSel.value;
      this.renderAiBar();
      window.requestAnimationFrame(() => {
        const inp = this.aiBarEl?.querySelector<HTMLInputElement>("input.pn-ai-bar-input");
        inp?.focus();
      });
    };

    const iconsBtn = metaLeft.createEl("button", {
      cls: `pn-ai-bar-chip ${this.aiIncludeStickers ? "is-on" : ""}`,
      attr: { type: "button" }
    });
    const iconsIco = iconsBtn.createSpan({ cls: "pn-ai-bar-chip-ico" });
    setIcon(iconsIco, "shapes");
    iconsBtn.createSpan({ text: "Icons" });
    this.attachTooltip(
      iconsBtn,
      this.aiIncludeStickers
        ? "Attach matching Lucide icons to generated branches"
        : "Generate text-only branches without icons"
    );
    iconsBtn.onclick = (e) => {
      e.stopPropagation();
      this.aiIncludeStickers = !this.aiIncludeStickers;
      this.renderAiBar();
    };

    const metaRight = metaRow.createDiv({ cls: "pn-ai-bar-meta-group" });
    const activeModel =
      (this.plugin.settings.aiModel || "").trim() ||
      DEFAULT_AI_MODELS[this.plugin.settings.aiProvider || "gemini"];
    const modelBtn = metaRight.createEl("button", {
      cls: "pn-ai-bar-model-btn",
      text: activeModel,
      attr: { type: "button" }
    });
    this.attachTooltip(modelBtn, "Open full AI modal (change model & skills)");
    modelBtn.onclick = (e) => {
      e.stopPropagation();
      this.openAiModal();
    };

    const closeBtn = metaRight.createEl("button", {
      cls: "pn-ai-bar-close",
      attr: { type: "button" }
    });
    setIcon(closeBtn, "x");
    this.attachTooltip(closeBtn, { title: "Hide AI bar", subtitle: "Esc" });
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      this.aiBarOpen = false;
      this.aiBarDismissed = true;
      this.renderAiBar();
      this.renderFloatingActions();
    };

    if (prevFocused) {
      input.focus();
    }
  }

  private openAiModal(): void {
    const targetId = this.selectedNodeId ?? this.doc.roots[0]?.id;
    if (!targetId) return;
    const found = this.findNodeAndParent(targetId);
    if (!found) return;

    const modal = new PureNodeAiModal(
      this.app,
      this.plugin,
      found.node,
      this.doc.roots,
      (result) => {
        this.applyAiResultToNode(found.node, result, false);
      }
    );
    modal.open();
  }

  // ==================== INTERACTIONS: PAN, ZOOM, DRAG, KEYBOARD ====================

  private bindStageEvents(): void {
    // Prevent Obsidian Mobile / iPadOS gesture recognizers from hijacking
    // horizontal canvas pans or drags to open the left/right sidebars.
    this.stageEl.addEventListener(
      "touchmove",
      (e) => {
        if (!document.body.classList.contains("is-mobile")) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest(".pn-view-popover, .pn-outline-panel, input, textarea, select")) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false }
    );

    // Two-finger pinch-to-zoom (and two-finger pan) on iPad / touch devices
    const pruneStaleTouchPointers = (now: number) => {
      for (const [id, pt] of this.activeTouchPointers) {
        if (now - pt.lastSeen > 1500) {
          this.activeTouchPointers.delete(id);
        }
      }
      if (this.activeTouchPointers.size < 2) {
        this.pinchState = null;
      }
    };

    this.stageEl.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType !== "touch") return;
        if (
          (e.target as HTMLElement | null)?.closest(
            ".pn-hud, .pn-touch-bar, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle, .pn-ai-bar, .pn-shortcut-bar, .pn-tooltip, .pn-color-popover"
          )
        ) {
          return;
        }
        const now = Date.now();
        pruneStaleTouchPointers(now);
        this.activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY, lastSeen: now });
        if (this.activeTouchPointers.size === 2) {
          this.clearLongPress();
          this.dragState = null;
          const pts = Array.from(this.activeTouchPointers.values());
          const rect = this.stageEl.getBoundingClientRect();
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          this.pinchState = {
            startDist: Math.max(10, dist),
            startZoom: this.zoom,
            startMidX: (pts[0].x + pts[1].x) / 2 - rect.left,
            startMidY: (pts[0].y + pts[1].y) / 2 - rect.top,
            startPanX: this.panX,
            startPanY: this.panY
          };
          e.stopPropagation();
        }
      },
      true
    );

    this.stageEl.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType !== "touch") return;
        if (!this.activeTouchPointers.has(e.pointerId)) return;
        this.activeTouchPointers.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          lastSeen: Date.now()
        });
        if (this.pinchState && this.activeTouchPointers.size === 2) {
          e.preventDefault();
          e.stopPropagation();
          const pts = Array.from(this.activeTouchPointers.values());
          const rect = this.stageEl.getBoundingClientRect();
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
          const midY = (pts[0].y + pts[1].y) / 2 - rect.top;

          const scale = dist / this.pinchState.startDist;
          const nextZoom = Math.min(2.6, Math.max(0.25, this.pinchState.startZoom * scale));
          const worldMidX =
            (this.pinchState.startMidX - this.pinchState.startPanX) / this.pinchState.startZoom;
          const worldMidY =
            (this.pinchState.startMidY - this.pinchState.startPanY) / this.pinchState.startZoom;

          this.zoom = nextZoom;
          this.panX = midX - worldMidX * nextZoom;
          this.panY = midY - worldMidY * nextZoom;
          this.updateTransform();
          this.updatePopoverZoomText();
        }
      },
      true
    );

    const endTouchPointer = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      this.activeTouchPointers.delete(e.pointerId);
      if (this.activeTouchPointers.size < 2) {
        this.pinchState = null;
      }
    };
    this.registerDomEvent(window, "pointerup", endTouchPointer, true);
    this.registerDomEvent(window, "pointercancel", endTouchPointer, true);
    this.stageEl.addEventListener("lostpointercapture", (e) => {
      if (e.pointerType === "touch") {
        endTouchPointer(e);
      }
    });

    // iPadOS WebKit safety net: TouchEvent.touches.length is always authoritative,
    // so stale pointerIds from missed pointerup/pointercancel can never lock the canvas.
    this.registerDomEvent(
      this.stageEl,
      "touchstart",
      (e: TouchEvent) => {
        if (e.touches.length <= 1 && this.activeTouchPointers.size > 1) {
          let newestId: number | null = null;
          let newestPt: { x: number; y: number; lastSeen: number } | null = null;
          for (const [id, pt] of this.activeTouchPointers) {
            if (!newestPt || pt.lastSeen >= newestPt.lastSeen) {
              newestId = id;
              newestPt = pt;
            }
          }
          this.activeTouchPointers.clear();
          if (newestId !== null && newestPt) {
            this.activeTouchPointers.set(newestId, newestPt);
          }
          this.pinchState = null;
        }
      },
      { passive: true, capture: true }
    );
    const resetTouchesWhenEmpty = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        this.activeTouchPointers.clear();
        this.pinchState = null;
      }
    };
    this.registerDomEvent(window, "touchend", resetTouchesWhenEmpty, { passive: true });
    this.registerDomEvent(window, "touchcancel", resetTouchesWhenEmpty, { passive: true });
    const resetAllPointerState = () => {
      this.clearLongPress();
      this.activeTouchPointers.clear();
      this.pinchState = null;
      this.dragState = null;
    };
    this.registerDomEvent(window, "blur", resetAllPointerState);
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.hidden) {
        resetAllPointerState();
      }
    });

    this.stageEl.oncontextmenu = (e) => {
      if (
        (e.target as HTMLElement | null)?.closest(
          ".pn-hud, .pn-touch-bar, .pn-node, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
        )
      )
        return;
      e.preventDefault();
      if (Date.now() - this.lastMenuOpenTime < 650) return;
      this.openCanvasContextMenu(e);
    };

    this.stageEl.onpointerdown = (e) => {
      if (this.pinchState || this.activeTouchPointers.size >= 2) return;
      if (e.button !== 0 && e.button !== 1) return;
      if (
        (e.target as HTMLElement | null)?.closest(
          ".pn-hud, .pn-touch-bar, .pn-shortcut-bar, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
        )
      )
        return;
      this.stageEl.focus({ preventScroll: true });
      if (this.editingNodeId) return;

      this.clearLongPress();
      if (e.pointerType === "touch") {
        const cx = e.clientX;
        const cy = e.clientY;
        this.longPressTimer = window.setTimeout(() => {
          this.dragState = null;
          this.openCanvasContextMenu({ clientX: cx, clientY: cy });
        }, 520);
      }

      const useMarquee = e.button === 0 && (this.selectMode || e.shiftKey);
      if (useMarquee) {
        const marqueeEl = this.stageEl.createDiv({ cls: "pn-marquee" });
        this.dragState = {
          mode: "marquee",
          startClientX: e.clientX,
          startClientY: e.clientY,
          curClientX: e.clientX,
          curClientY: e.clientY,
          additive: e.metaKey || e.ctrlKey,
          marqueeEl
        };
      } else {
        this.dragState = {
          mode: "pan",
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: this.panX,
          startPanY: this.panY
        };
      }
      this.safeSetPointerCapture(this.stageEl, e.pointerId);
    };

    this.stageEl.onpointermove = (e) => {
      if (this.longPressTimer !== null && this.dragState && ("startClientX" in this.dragState)) {
        if (Math.hypot(e.clientX - this.dragState.startClientX, e.clientY - this.dragState.startClientY) > 8) {
          this.clearLongPress();
        }
      }
      if (!this.dragState) return;
      if (this.dragState.mode === "pan") {
        this.panX = this.dragState.startPanX + (e.clientX - this.dragState.startClientX);
        this.panY = this.dragState.startPanY + (e.clientY - this.dragState.startClientY);
        this.updateTransform();
      } else if (this.dragState.mode === "node") {
        this.handleNodePointerMove(e);
      } else if (this.dragState.mode === "add-child") {
        this.handleAddChildPointerMove(e);
      } else if (this.dragState.mode === "marquee") {
        this.handleMarqueePointerMove(e);
      } else if (this.dragState.mode === "resize") {
        this.handleResizePointerMove(e);
      }
    };

    const endDrag = (e: PointerEvent) => {
      this.clearLongPress();
      if (!this.dragState) return;
      if (this.dragState.mode === "pan") {
        const moved = Math.hypot(
          e.clientX - this.dragState.startClientX,
          e.clientY - this.dragState.startClientY
        );
        const tapLimit = e.pointerType === "touch" ? 10 : 5;
        if (moved < tapLimit && (this.selectedNodeId || this.selectedNodeIds.size > 0)) {
          this.selectOnly(null);
          this.renderAll();
        }
      } else if (this.dragState.mode === "node") {
        this.handleNodePointerUp(e);
      } else if (this.dragState.mode === "add-child") {
        this.handleAddChildPointerUp();
      } else if (this.dragState.mode === "marquee") {
        this.handleMarqueePointerUp();
      } else if (this.dragState.mode === "resize") {
        this.handleResizePointerUp();
      }
      this.dragState = null;
    };

    this.stageEl.onpointerup = endDrag;
    this.stageEl.onpointercancel = endDrag;

    this.stageEl.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = this.stageEl.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;

        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 40) {
          const factor = e.deltaY < 0 ? 1.09 : 0.92;
          const nextZoom = Math.min(2.6, Math.max(0.25, this.zoom * factor));
          const ratio = nextZoom / this.zoom;
          this.panX = cursorX - (cursorX - this.panX) * ratio;
          this.panY = cursorY - (cursorY - this.panY) * ratio;
          this.zoom = nextZoom;
          this.updateTransform();
          this.updatePopoverZoomText();
        } else {
          this.panX -= e.deltaX;
          this.panY -= e.deltaY;
          this.updateTransform();
        }
      },
      { passive: false }
    );

    // Capture keyboard events cleanly on the stage (prevents Obsidian from stealing Tab / Cmd+A)
    this.stageEl.addEventListener(
      "keydown",
      (e) => {
        if (this.editingNodeId) return;
        const target = e.target;
        if (target instanceof HTMLElement) {
          const isFormControl =
            target.instanceOf(HTMLInputElement) ||
            target.instanceOf(HTMLTextAreaElement) ||
            target.instanceOf(HTMLSelectElement) ||
            target.isContentEditable;
          if (isFormControl) return;
          if (
            e.key !== "Escape" &&
            target.closest(".pn-ai-bar-host, .pn-view-popover, .pn-floating-actions, .pn-touch-bar")
          ) {
            return;
          }
        }
        const mod = e.metaKey || e.ctrlKey;

        if (e.key === "Escape") {
          if (this.aiBarOpen) {
            e.preventDefault();
            this.aiBarOpen = false;
            this.aiBarDismissed = true;
            this.renderAiBar();
            this.renderFloatingActions();
          } else if (this.viewPopoverOpen) {
            e.preventDefault();
            this.viewPopoverOpen = false;
            this.renderViewPopover();
            this.renderFloatingActions();
          } else if (this.connectSourceId) {
            e.preventDefault();
            this.connectSourceId = null;
            this.renderAll();
          } else if (this.selectedNodeIds.size > 1) {
            e.preventDefault();
            this.selectOnly(this.selectedNodeId);
            this.renderAll();
          }
          return;
        }
        if (mod && e.key.toLowerCase() === "a") {
          e.preventDefault();
          e.stopPropagation();
          this.selectAllNodes();
          return;
        }
        if (mod && e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) this.redo();
          else this.undo();
          return;
        }
        if (e.key === "Tab" || e.key === "Insert" || (e.key === "Enter" && e.shiftKey)) {
          e.preventDefault();
          e.stopPropagation();
          this.addChildToSelected();
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          this.addSiblingToSelected();
          return;
        }
        if (e.key === " " || e.key === "F2") {
          if (this.selectedNodeId) {
            e.preventDefault();
            e.stopPropagation();
            this.startEditing(this.selectedNodeId);
          }
          return;
        }
        if (e.key === "Backspace" || e.key === "Delete") {
          if (this.selectedNodeIds.size > 0) {
            e.preventDefault();
            e.stopPropagation();
            this.deleteSelectedNodes();
          }
          return;
        }
        if (e.key.toLowerCase() === "f" && !mod) {
          e.preventDefault();
          this.focusSelectedNodes();
          return;
        }
        if (mod && e.key === ".") {
          if (this.selectedNodeId) {
            e.preventDefault();
            const found = this.findNodeAndParent(this.selectedNodeId);
            if (found && found.node.children.length > 0) {
              this.commitChange(() => {
                found.node.collapsed = !found.node.collapsed;
              });
            }
          }
          return;
        }
        if (e.key === "0") {
          e.preventDefault();
          this.zoomToFit();
          return;
        }
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
          e.preventDefault();
          this.navigateByArrow(e.key);
        }
      },
      true
    );
  }

  private handleNodePointerDown(e: PointerEvent, box: LayoutNodeBox): void {
    if (this.pinchState || this.activeTouchPointers.size >= 2) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    this.stageEl.focus({ preventScroll: true });

    if (this.connectSourceId) {
      if (this.connectSourceId !== box.node.id) {
        const src = this.findNodeAndParent(this.connectSourceId);
        if (src) {
          this.commitChange(() => {
            this.doc.connections.push({
              id: createNodeId(),
              fromKey: src.node.metaKey,
              toKey: box.node.metaKey
            });
          });
        }
      }
      this.connectSourceId = null;
      this.renderAll();
      return;
    }

    // Shift+Click or Cmd/Ctrl+Click toggles multi-selection
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      if (this.selectedNodeIds.has(box.node.id) && this.selectedNodeIds.size > 1) {
        this.selectedNodeIds.delete(box.node.id);
        if (this.selectedNodeId === box.node.id) {
          this.selectedNodeId = Array.from(this.selectedNodeIds)[0] ?? null;
        }
      } else {
        this.selectedNodeIds.add(box.node.id);
        this.selectedNodeId = box.node.id;
      }
      this.renderAll();
      return;
    }

    const isTouch =
      e.pointerType === "touch" ||
      e.pointerType === "pen" ||
      document.body.classList.contains("is-mobile");

    const wasAlreadyMultiSelected =
      this.selectedNodeIds.size > 1 && this.selectedNodeIds.has(box.node.id);

    if (!wasAlreadyMultiSelected) {
      this.selectOnly(box.node.id);
      if (this.viewPopoverOpen && this.viewPopoverTab === "node") {
        this.renderViewPopover();
      }
      this.htmlLayerEl
        .querySelectorAll(".pn-node.is-selected")
        .forEach((el) => el.removeClass("is-selected"));
      this.svgEl
        .querySelectorAll(".pn-node-shape.is-selected")
        .forEach((el) => el.classList.remove("is-selected"));
      this.htmlLayerEl.querySelector(`[data-node-id="${box.node.id}"]`)?.addClass("is-selected");
      this.svgEl
        .querySelector(`g[data-node-id="${box.node.id}"] .pn-node-shape`)
        ?.classList.add("is-selected");
    } else {
      this.selectedNodeId = box.node.id;
    }

    // Collect top-level selected nodes (skip descendants whose ancestor is also selected)
    const rawIds = Array.from(this.selectedNodeIds);
    const topIds = rawIds.filter(
      (id) => !rawIds.some((other) => other !== id && this.isDescendant(other, id))
    );
    const dragNodes = topIds
      .map((id) => {
        const f = this.findNodeAndParent(id);
        const b = this.boxMap.get(id);
        if (!f || !b) return null;
        return {
          id,
          isRoot: !f.parent,
          origDx: f.node.manualOffset?.dx ?? 0,
          origDy: f.node.manualOffset?.dy ?? 0,
          origRootPos: f.node.rootPosition ? { ...f.node.rootPosition } : { x: b.x, y: b.y }
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const draggedIds = new Set(dragNodes.map((d) => d.id));
    const lockedRootY = new Map<string, number>();
    for (const r of this.doc.roots) {
      if (!draggedIds.has(r.id)) {
        const rb = this.boxMap.get(r.id);
        if (rb) lockedRootY.set(r.id, rb.y);
      }
    }

    this.dragState = {
      mode: "node",
      nodeId: box.node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      dragNodes,
      wasAlreadyMultiSelected,
      moved: false,
      dropTargetId: null,
      hoverCandidateId: null,
      hoverHoldTimer: null,
      isTouch,
      lockedRootY
    };
    this.clearLongPress();
    if (e.pointerType === "touch") {
      const cx = e.clientX;
      const cy = e.clientY;
      this.longPressTimer = window.setTimeout(() => {
        this.dragState = null;
        this.openNodeContextMenu({ clientX: cx, clientY: cy }, box);
      }, 520);
    }
    this.safeSetPointerCapture(this.stageEl, e.pointerId);
  }

  private handleNodePointerMove(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "node") return;
    const dxScreen = e.clientX - this.dragState.startClientX;
    const dyScreen = e.clientY - this.dragState.startClientY;

    const dragThreshold = this.dragState.isTouch ? 10 : 5;
    if (!this.dragState.moved && Math.hypot(dxScreen, dyScreen) < dragThreshold) {
      return;
    }
    this.dragState.moved = true;

    const dxWorld = dxScreen / this.zoom;
    const dyWorld = dyScreen / this.zoom;

    for (const item of this.dragState.dragNodes) {
      const f = this.findNodeAndParent(item.id);
      if (!f) continue;
      if (item.isRoot) {
        const base = item.origRootPos ?? { x: 0, y: 0 };
        f.node.rootPosition = {
          x: base.x + dxWorld,
          y: base.y + dyWorld
        };
      } else {
        f.node.manualOffset = {
          dx: item.origDx + dxWorld,
          dy: item.origDy + dyWorld
        };
      }
    }

    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const layoutRes = computeLayout(
      this.doc,
      theme,
      this.expandedOverrideIds,
      this.isHideCompletedTasks(),
      this.isShowBranchCounts(),
      this.dragState.lockedRootY,
      this.completingNodeIds
    );
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;
    this.renderCanvas(theme);

    const draggedBox = this.boxMap.get(this.dragState.nodeId);
    const reparentableIds = this.dragState.dragNodes
      .filter((d) => !d.isRoot)
      .map((d) => d.id);
    const draggedIdSet = new Set(this.dragState.dragNodes.map((d) => d.id));
    let candidateTarget: LayoutNodeBox | null = null;

    if (draggedBox && !e.shiftKey && reparentableIds.length > 0) {
      const stageRect = this.stageEl.getBoundingClientRect();
      const ptrX = (e.clientX - stageRect.left - this.panX) / this.zoom;
      const ptrY = (e.clientY - stageRect.top - this.panY) / this.zoom;
      const dragLeft = draggedBox.x - draggedBox.width / 2;
      const dragRight = draggedBox.x + draggedBox.width / 2;
      const dragTop = draggedBox.y - draggedBox.height / 2;
      const dragBottom = draggedBox.y + draggedBox.height / 2;

      let bestScore = Infinity;
      for (const candidate of this.boxes) {
        if (draggedIdSet.has(candidate.node.id)) continue;
        if (reparentableIds.some((id) => this.isDescendant(id, candidate.node.id))) continue;
        // Skip only if every reparentable node already has this exact parent
        const allAlreadyChildren = reparentableIds.every(
          (id) => this.findNodeAndParent(id)?.parent?.id === candidate.node.id
        );
        if (allAlreadyChildren) continue;

        const cLeft = candidate.x - candidate.width / 2;
        const cRight = candidate.x + candidate.width / 2;
        const cTop = candidate.y - candidate.height / 2;
        const cBottom = candidate.y + candidate.height / 2;

        const ptrPad = 14;
        const ptrInside =
          ptrX >= cLeft - ptrPad &&
          ptrX <= cRight + ptrPad &&
          ptrY >= cTop - ptrPad &&
          ptrY <= cBottom + ptrPad;
        const boxesOverlap =
          dragLeft <= cRight &&
          dragRight >= cLeft &&
          dragTop <= cBottom &&
          dragBottom >= cTop;

        if (!ptrInside && !boxesOverlap) continue;

        const dist = Math.hypot(candidate.x - ptrX, candidate.y - ptrY);
        const score = ptrInside ? dist : dist + 1000;
        if (score < bestScore) {
          bestScore = score;
          candidateTarget = candidate;
        }
      }
    }

    const nextCandidateId = candidateTarget ? candidateTarget.node.id : null;
    if (nextCandidateId !== this.dragState.hoverCandidateId) {
      if (this.dragState.hoverHoldTimer !== null) {
        window.clearTimeout(this.dragState.hoverHoldTimer);
        this.dragState.hoverHoldTimer = null;
      }
      this.dragState.hoverCandidateId = nextCandidateId;
      this.dragState.dropTargetId = null;

      if (nextCandidateId) {
        const lockedId = nextCandidateId;
        this.dragState.hoverHoldTimer = window.setTimeout(() => {
          if (
            !this.dragState ||
            this.dragState.mode !== "node" ||
            this.dragState.hoverCandidateId !== lockedId
          ) {
            return;
          }
          this.dragState.hoverHoldTimer = null;
          this.dragState.dropTargetId = lockedId;
          this.renderDropTargetVisuals();
        }, 260);
      }
    }

    this.renderDropTargetVisuals();
  }

  private renderDropTargetVisuals(): void {
    this.htmlLayerEl
      .querySelectorAll(".pn-node.is-drop-target, .pn-node.is-drop-hover")
      .forEach((el) => {
        el.removeClass("is-drop-target");
        el.removeClass("is-drop-hover");
      });
    this.svgEl.querySelectorAll(".pn-reparent-ghost").forEach((el) => el.remove());

    if (!this.dragState || this.dragState.mode !== "node") return;
    const draggedBox = this.boxMap.get(this.dragState.nodeId);
    if (!draggedBox) return;

    if (this.dragState.dropTargetId) {
      const dropTarget = this.boxMap.get(this.dragState.dropTargetId);
      if (!dropTarget) return;
      const targetEl = this.htmlLayerEl.querySelector(`[data-node-id="${dropTarget.node.id}"]`);
      targetEl?.addClass("is-drop-target");

      const ghostBoxes = this.dragState.dragNodes
        .filter((d) => !d.isRoot)
        .map((d) => this.boxMap.get(d.id))
        .filter((b): b is LayoutNodeBox => Boolean(b));
      for (const gb of ghostBoxes) {
        const ghost = document.createElementNS(SVG_NS, "path");
        const branch = buildBranchPath(
          dropTarget.x,
          dropTarget.y,
          gb.x,
          gb.y,
          "dashed",
          1,
          this.isTopDownLayout()
        );
        ghost.setAttribute("class", "pn-reparent-ghost");
        ghost.setAttribute("d", branch.d);
        ghost.setAttribute("fill", "none");
        ghost.setAttribute("stroke", dropTarget.color);
        ghost.setAttribute("stroke-width", "2.5");
        ghost.setAttribute("stroke-dasharray", "6 4");
        this.svgEl.appendChild(ghost);
      }
    } else if (this.dragState.hoverCandidateId) {
      const hoverEl = this.htmlLayerEl.querySelector(
        `[data-node-id="${this.dragState.hoverCandidateId}"]`
      );
      hoverEl?.addClass("is-drop-hover");
    }
  }

  private handleNodePointerUp(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "node") return;
    if (this.dragState.hoverHoldTimer !== null) {
      window.clearTimeout(this.dragState.hoverHoldTimer);
      this.dragState.hoverHoldTimer = null;
    }
    if (!this.dragState.moved) {
      if (this.dragState.wasAlreadyMultiSelected) {
        this.selectOnly(this.dragState.nodeId);
        this.renderAll();
        return;
      }
      const now = Date.now();
      if (
        this.lastNodeClick &&
        this.lastNodeClick.nodeId === this.dragState.nodeId &&
        now - this.lastNodeClick.time < 380
      ) {
        this.lastNodeClick = null;
        this.startEditing(this.dragState.nodeId);
      } else {
        this.lastNodeClick = { nodeId: this.dragState.nodeId, time: now };
        this.renderAll();
      }
      return;
    }

    const { nodeId, dropTargetId, dragNodes } = this.dragState;

    if (dropTargetId) {
      const movableIds = dragNodes.filter((d) => !d.isRoot).map((d) => d.id);
      this.reparentNodes(movableIds, dropTargetId);
      return;
    }

    if (e.shiftKey) {
      const found = this.findNodeAndParent(nodeId);
      if (found && found.parent) {
        this.detachNodeAsRoot(nodeId);
        return;
      }
    }

    this.history.push(this.doc);
    assignMetaKeys(this.doc.roots);
    this.scheduleSave();
    this.renderAll();
  }

  private matchSelectedNodeSizes(
    targets: MindNode[],
    mode: "reference" | "largest" | "smallest" | "width" | "height" | "reset",
    referenceBox?: LayoutNodeBox
  ): void {
    if (targets.length === 0) return;
    if (mode === "reset") {
      this.commitChange(() => {
        for (const n of targets) {
          const targetStyle = n.style;
          targetStyle.customWidth = undefined;
          targetStyle.customHeight = undefined;
        }
      });
      return;
    }

    const boxes = targets
      .map((n) => this.boxMap.get(n.id))
      .filter((b): b is LayoutNodeBox => Boolean(b));
    if (boxes.length === 0) return;

    const allIconOnly = targets.every((n) => Boolean(n.style.sticker?.hideText));
    const stickerSizes = targets
      .map((n) =>
        n.style.sticker
          ? n.style.sticker.size ?? (n.style.sticker.type === "emoji" ? 28 : 24)
          : null
      )
      .filter((s): s is number => s !== null);

    let targetW: number | null = null;
    let targetH: number | null = null;
    let targetStickerSize: number | null = null;

    if (mode === "reference" && referenceBox) {
      targetW = Math.round(referenceBox.width);
      targetH = Math.round(referenceBox.height);
      if (referenceBox.node.style.sticker?.hideText) {
        const refSticker = referenceBox.node.style.sticker;
        targetStickerSize = refSticker.size ?? (refSticker.type === "emoji" ? 28 : 24);
      }
    } else if (mode === "largest") {
      targetW = Math.round(Math.max(...boxes.map((b) => b.width)));
      targetH = Math.round(Math.max(...boxes.map((b) => b.height)));
      if (allIconOnly && stickerSizes.length > 0) {
        targetStickerSize = Math.max(...stickerSizes);
      }
    } else if (mode === "smallest") {
      targetW = Math.round(Math.min(...boxes.map((b) => b.width)));
      targetH = Math.round(Math.min(...boxes.map((b) => b.height)));
      if (allIconOnly && stickerSizes.length > 0) {
        targetStickerSize = Math.min(...stickerSizes);
      }
    } else if (mode === "width") {
      targetW = Math.round(Math.max(...boxes.map((b) => b.width)));
    } else if (mode === "height") {
      targetH = Math.round(Math.max(...boxes.map((b) => b.height)));
    }

    this.commitChange(() => {
      for (const n of targets) {
        const b = this.boxMap.get(n.id);
        const targetStyle = n.style;
        const resolvedShape = b ? this.resolveShape(b) : targetStyle.shape ?? "rounded";
        const isSquareShape = resolvedShape === "circle" || resolvedShape === "star";

        if (targetW !== null && targetH !== null) {
          if (isSquareShape) {
            const d = mode === "smallest" ? Math.min(targetW, targetH) : Math.max(targetW, targetH);
            targetStyle.customWidth = d;
            targetStyle.customHeight = d;
          } else {
            targetStyle.customWidth = targetW;
            targetStyle.customHeight = targetH;
          }
        } else if (targetW !== null) {
          targetStyle.customWidth = targetW;
          if (isSquareShape) {
            targetStyle.customHeight = targetW;
          }
        } else if (targetH !== null) {
          targetStyle.customHeight = targetH;
          if (isSquareShape) {
            targetStyle.customWidth = targetH;
          }
        }

        if (targetStickerSize !== null && targetStyle.sticker?.hideText) {
          targetStyle.sticker.size = targetStickerSize;
        }
      }
    });
  }

  private handleResizePointerMove(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "resize") return;
    const dxWorld = (e.clientX - this.dragState.startClientX) / this.zoom;
    const dyWorld = (e.clientY - this.dragState.startClientY) / this.zoom;
    if (!this.dragState.moved && Math.hypot(dxWorld, dyWorld) < 3) return;
    this.dragState.moved = true;

    for (const target of this.dragState.targets) {
      const found = this.findNodeAndParent(target.id);
      if (!found) continue;

      let nextW = Math.round(Math.max(56, target.startW + dxWorld * 2));
      let nextH = Math.round(Math.max(30, target.startH + dyWorld * 2));
      if (target.keepSquare) {
        const d = Math.max(56, Math.round(target.startW + Math.max(dxWorld, dyWorld) * 2));
        nextW = d;
        nextH = d;
      }

      found.node.style.customWidth = nextW;
      found.node.style.customHeight = nextH;
    }

    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const layoutRes = computeLayout(
      this.doc,
      theme,
      this.expandedOverrideIds,
      this.isHideCompletedTasks(),
      this.isShowBranchCounts(),
      undefined,
      this.completingNodeIds
    );
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;
    this.renderCanvas(theme);
  }

  private handleResizePointerUp(): void {
    if (!this.dragState || this.dragState.mode !== "resize") return;
    if (!this.dragState.moved) return;
    this.history.push(this.doc);
    assignMetaKeys(this.doc.roots);
    this.scheduleSave();
    this.renderAll();
  }

  private handleMarqueePointerMove(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "marquee") return;
    this.dragState.curClientX = e.clientX;
    this.dragState.curClientY = e.clientY;

    const rect = this.stageEl.getBoundingClientRect();
    const x1 = Math.min(this.dragState.startClientX, e.clientX) - rect.left;
    const y1 = Math.min(this.dragState.startClientY, e.clientY) - rect.top;
    const w = Math.abs(e.clientX - this.dragState.startClientX);
    const h = Math.abs(e.clientY - this.dragState.startClientY);

    const el = this.dragState.marqueeEl;
    el.style.left = `${x1}px`;
    el.style.top = `${y1}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  }

  private handleMarqueePointerUp(): void {
    if (!this.dragState || this.dragState.mode !== "marquee") return;
    const { startClientX, startClientY, curClientX, curClientY, additive, marqueeEl } =
      this.dragState;
    marqueeEl.remove();

    const dragDist = Math.hypot(curClientX - startClientX, curClientY - startClientY);
    if (dragDist < 5) {
      if (!additive) {
        this.selectedNodeIds.clear();
        this.selectedNodeId = null;
        this.renderAll();
      }
      return;
    }

    const rect = this.stageEl.getBoundingClientRect();
    const minWX = (Math.min(startClientX, curClientX) - rect.left - this.panX) / this.zoom;
    const maxWX = (Math.max(startClientX, curClientX) - rect.left - this.panX) / this.zoom;
    const minWY = (Math.min(startClientY, curClientY) - rect.top - this.panY) / this.zoom;
    const maxWY = (Math.max(startClientY, curClientY) - rect.top - this.panY) / this.zoom;

    if (!additive) {
      this.selectedNodeIds.clear();
    }
    let lastHit: string | null = null;
    for (const box of this.boxes) {
      const hit =
        box.x + box.width / 2 >= minWX &&
        box.x - box.width / 2 <= maxWX &&
        box.y + box.height / 2 >= minWY &&
        box.y - box.height / 2 <= maxWY;
      if (hit) {
        this.selectedNodeIds.add(box.node.id);
        lastHit = box.node.id;
      }
    }
    if (lastHit) {
      this.selectedNodeId = lastHit;
    } else if (!additive) {
      this.selectedNodeId = null;
    }
    this.renderAll();
  }

  private handleAddChildPointerMove(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "add-child") return;
    const dist = Math.hypot(
      e.clientX - this.dragState.startClientX,
      e.clientY - this.dragState.startClientY
    );
    if (!this.dragState.moved && dist < 6) return;
    this.dragState.moved = true;

    const parentBox = this.boxMap.get(this.dragState.parentId);
    if (!parentBox) return;

    const stageRect = this.stageEl.getBoundingClientRect();
    const worldX = (e.clientX - stageRect.left - this.panX) / this.zoom;
    const worldY = (e.clientY - stageRect.top - this.panY) / this.zoom;
    this.dragState.dropWorldX = worldX;
    this.dragState.dropWorldY = worldY;

    const isVertical = this.isTopDownLayout();
    const goesRight = worldX >= parentBox.x;
    const x1 = isVertical
      ? parentBox.x
      : goesRight
        ? parentBox.x + parentBox.width / 2
        : parentBox.x - parentBox.width / 2;
    const y1 = isVertical ? parentBox.y + parentBox.height / 2 : parentBox.y;

    const branch = buildBranchPath(x1, y1, worldX, worldY, "dashed", 1, isVertical);

    if (!this.dragState.ghostPathEl) {
      const pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke", this.dragState.color);
      pathEl.setAttribute("stroke-width", "2.5");
      pathEl.setAttribute("stroke-dasharray", "6 4");
      pathEl.setAttribute("stroke-linecap", "round");
      this.svgEl.appendChild(pathEl);
      this.dragState.ghostPathEl = pathEl;
    }
    this.dragState.ghostPathEl.setAttribute("d", branch.d);

    if (!this.dragState.ghostNodeEl) {
      const ghostEl = this.htmlLayerEl.createDiv({
        cls: "pn-ghost-node",
        text: "New Idea"
      });
      ghostEl.style.borderColor = this.dragState.color;
      this.dragState.ghostNodeEl = ghostEl;
    }
    this.dragState.ghostNodeEl.style.left = `${worldX}px`;
    this.dragState.ghostNodeEl.style.top = `${worldY}px`;
  }

  private handleAddChildPointerUp(): void {
    if (!this.dragState || this.dragState.mode !== "add-child") return;
    const { parentId, side, moved, ghostPathEl, ghostNodeEl, dropWorldX, dropWorldY } =
      this.dragState;
    ghostPathEl?.remove();
    ghostNodeEl?.remove();

    if (!moved) {
      this.addChildToNode(parentId, side);
      return;
    }

    const parentBox = this.boxMap.get(parentId);
    const isRootParent = this.doc.roots.some((r) => r.id === parentId);
    const finalSide: "left" | "right" | undefined =
      isRootParent && this.isBalancedLayout() && parentBox
        ? dropWorldX < parentBox.x
          ? "left"
          : "right"
        : side;

    this.addChildToNode(parentId, finalSide, { x: dropWorldX, y: dropWorldY });
  }

  // ==================== CONTEXT MENUS (MAC & IPAD) ====================

  private safeSetPointerCapture(el: HTMLElement, pointerId: number): void {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore WebKit/mobile InvalidStateError if pointer already ended or cancelled
    }
  }

  private clearLongPress(): void {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private addMenuSubmenu(
    menu: Menu,
    title: string,
    icon: string,
    populate: (sub: Menu) => void
  ): void {
    menu.addItem((item: MenuItem) => {
      item.setTitle(title).setIcon(icon);
      const sub = (item as unknown as { setSubmenu?: () => Menu }).setSubmenu?.();
      if (sub) {
        populate(sub);
      }
    });
  }

  private closeDisplayPopover(): void {
    this.displayPopoverCleanup?.();
    this.displayPopoverCleanup = null;
    if (this.displayPopoverEl) {
      this.displayPopoverEl.remove();
      this.displayPopoverEl = null;
    }
  }

  private openDisplayChecklistPopover(
    pos: { clientX: number; clientY: number },
    targets: MindNode[],
    box: LayoutNodeBox
  ): void {
    this.closeDisplayPopover();
    const isMulti = targets.length > 1;
    const pop = this.stageEl.createDiv({ cls: "pn-display-popover" });
    this.displayPopoverEl = pop;
    pop.onpointerdown = (e) => e.stopPropagation();
    pop.onclick = (e) => e.stopPropagation();

    const renderItems = () => {
      pop.empty();
      const head = pop.createDiv({ cls: "pn-display-pop-head" });
      head.createSpan({ text: "Display" });
      const doneBtn = head.createEl("button", {
        cls: "pn-link-btn",
        text: "Done",
        attr: { type: "button" }
      });
      doneBtn.onclick = () => this.closeDisplayPopover();

      const addCheckRow = (label: string, checked: boolean, onClick: () => void) => {
        const btn = pop.createEl("button", {
          cls: `pn-display-pop-item ${checked ? "is-active" : ""}`,
          attr: { type: "button", "aria-pressed": String(checked) }
        });
        btn.createSpan({ text: label });
        const chk = btn.createSpan({ cls: "pn-display-pop-check" });
        setIcon(chk, "check");
        btn.onclick = () => {
          onClick();
          renderItems();
        };
      };

      const stickerTargets = targets.filter((n) => Boolean(n.style.sticker?.value));
      const indicatorTargets = targets.filter(
        (n) => this.getDescendantTaskStats(n).total > 0 || Boolean(n.isTask)
      );
      const hasCompletedInSelection = targets.some(
        (n) => (n.isTask && n.taskChecked) || this.getDescendantTaskStats(n).done > 0
      );
      const countTargets = targets.filter((n) => n.children.length > 0);
      const hasDisplayToggles =
        stickerTargets.length > 0 ||
        indicatorTargets.length > 0 ||
        hasCompletedInSelection ||
        countTargets.length > 0;

      if (stickerTargets.length > 0) {
        const textVisible = !stickerTargets.every((n) => Boolean(n.style.sticker?.hideText));
        addCheckRow("Show Text", textVisible, () => {
          this.commitChange(() => {
            const nextHide = textVisible;
            for (const n of stickerTargets) {
              const targetSticker = n.style.sticker;
              if (targetSticker) {
                targetSticker.hideText = nextHide || undefined;
              }
            }
          });
        });
      }

      if (indicatorTargets.length > 0) {
        const allProgress = indicatorTargets.every(
          (n) => this.getDescendantTaskStats(n).total > 0
        );
        const allLeafTask = indicatorTargets.every(
          (n) => this.getDescendantTaskStats(n).total === 0 && Boolean(n.isTask)
        );
        const indicatorVisible = !indicatorTargets.every((n) =>
          Boolean(n.style.hideTaskIndicator)
        );
        const indicatorNoun = allProgress
          ? "Progress Indicator"
          : allLeafTask
            ? "Task Indicator"
            : "Task Indicators";
        addCheckRow(indicatorNoun, indicatorVisible, () => {
          this.commitChange(() => {
            const nextHide = indicatorVisible;
            for (const n of indicatorTargets) {
              const targetStyle = n.style;
              targetStyle.hideTaskIndicator = nextHide || undefined;
            }
          });
        });
      }

      if (indicatorTargets.length > 0) {
        const taskTargetRoots: MindNode[] = [];
        const seenRootIds = new Set<string>();
        for (const n of indicatorTargets) {
          const r = this.findNodeAndParent(n.id)?.root;
          if (r && !seenRootIds.has(r.id)) {
            seenRootIds.add(r.id);
            taskTargetRoots.push(r);
          }
        }
        if (taskTargetRoots.length > 0) {
          const showingCompleted = !taskTargetRoots.every((r) =>
            this.isHideCompletedTasksForRoot(r)
          );
          addCheckRow("Show Completed Tasks", showingCompleted, () => {
            this.commitChange(() => {
              const nextHide = showingCompleted;
              for (const r of taskTargetRoots) {
                r.hideCompletedTasks = nextHide;
              }
            });
            if (this.viewPopoverOpen) this.renderViewPopover();
            renderItems();
          });
        }
      }

      if (countTargets.length > 0) {
        const countVisible = !countTargets.every((n) => Boolean(n.style.hideCountBadge));
        addCheckRow("Collapsed Counter", countVisible, () => {
          this.commitChange(() => {
            const nextHide = countVisible;
            for (const n of countTargets) {
              const targetStyle = n.style;
              targetStyle.hideCountBadge = nextHide || undefined;
            }
          });
        });
      }

      if (hasDisplayToggles) {
        pop.createDiv({ cls: "pn-pop-divider" });
      }

      const curLine = !isMulti ? box.node.style.lineStyle ?? this.doc.defaultLineStyle : null;
      const lineStyles: Array<[BranchLineStyle, string]> = [
        ["tapered", "Tapered Branch"],
        ["uniform", "Uniform Branch"],
        ["dashed", "Dashed Branch"]
      ];
      for (const [val, label] of lineStyles) {
        addCheckRow(label, curLine === val, () => {
          this.commitChange(() => {
            for (const n of targets) n.style.lineStyle = val;
          });
        });
      }
    };

    renderItems();

    const stageRect = this.stageEl.getBoundingClientRect();
    const popW = 200;
    const popH = Math.max(180, pop.offsetHeight || 220);
    const left = Math.max(
      12,
      Math.min(pos.clientX - stageRect.left, stageRect.width - popW - 12)
    );
    const top = Math.max(
      12,
      Math.min(pos.clientY - stageRect.top, stageRect.height - popH - 12)
    );
    pop.setCssStyles({ left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });

    const onOutside = (ev: PointerEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && pop.contains(t)) return;
      this.closeDisplayPopover();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") this.closeDisplayPopover();
    };
    window.setTimeout(() => {
      window.addEventListener("pointerdown", onOutside, true);
      window.addEventListener("keydown", onKey, true);
    }, 0);
    this.displayPopoverCleanup = () => {
      window.removeEventListener("pointerdown", onOutside, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }

  private openNativeColorPicker(
    initialHex: string,
    onPick: (hex: string) => void,
    title = "Custom Color"
  ): void {
    const startHex = /^#[0-9a-f]{6}$/i.test(initialHex) ? initialHex : "#1a4ba8";
    const modal = new Modal(this.app);
    modal.modalEl.addClass("pn-color-modal");
    modal.titleEl.setText(title);

    const body = modal.contentEl;
    body.addClass("pn-color-modal-body");

    const row = body.createDiv({ cls: "pn-color-modal-row" });
    const picker = row.createEl("input", {
      type: "color",
      cls: "pn-color-modal-swatch"
    });
    picker.value = startHex;

    const hexInput = row.createEl("input", {
      type: "text",
      cls: "pn-color-modal-hex",
      placeholder: "#1a4ba8"
    });
    hexInput.value = startHex;

    let currentHex = startHex;
    picker.addEventListener("input", () => {
      currentHex = picker.value;
      hexInput.value = currentHex;
    });
    hexInput.addEventListener("input", () => {
      const v = hexInput.value.trim();
      const normalized = v.startsWith("#") ? v : `#${v}`;
      if (/^#[0-9a-f]{6}$/i.test(normalized)) {
        currentHex = normalized;
        picker.value = normalized;
      }
    });

    const hint = body.createDiv({
      cls: "pn-color-modal-hint",
      text: "Click the color swatch to open the system color wheel, or enter a hex code."
    });
    void hint;

    const footer = body.createDiv({ cls: "pn-color-modal-footer" });
    const cancelBtn = footer.createEl("button", {
      text: "Cancel",
      attr: { type: "button" }
    });
    cancelBtn.onclick = () => modal.close();

    const applyBtn = footer.createEl("button", {
      cls: "mod-cta",
      text: "Apply",
      attr: { type: "button" }
    });
    const commit = () => {
      const raw = hexInput.value.trim();
      const normalized = raw.startsWith("#") ? raw : `#${raw}`;
      const finalHex = /^#[0-9a-f]{6}$/i.test(normalized) ? normalized : currentHex;
      onPick(finalHex);
      modal.close();
    };
    applyBtn.onclick = commit;
    hexInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      }
    });

    modal.open();
  }

  private openCanvasContextMenu(pos: { clientX: number; clientY: number }): void {
    const rect = this.stageEl.getBoundingClientRect();
    const worldX = (pos.clientX - rect.left - this.panX) / this.zoom;
    const worldY = (pos.clientY - rect.top - this.panY) / this.zoom;

    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("New Root Node Here")
        .setIcon("plus-circle")
        .onClick(() => this.addNewRootAt(worldX, worldY))
    );
    if (this.hasAnyFoldedNodes()) {
      menu.addItem((item) =>
        item
          .setTitle("Expand All Branches")
          .setIcon("unfold-vertical")
          .onClick(() => this.expandAllBranches())
      );
    }
    menu.addSeparator();

    this.addMenuSubmenu(menu, "Layout", "git-fork", (sub) => {
      const layouts: Array<[LayoutMode, string]> = [
        ["mindmap", "Map (Balanced)"],
        ["right", "Right"],
        ["left", "Left"],
        ["radial", "Radial"],
        ["line", "Line"],
        ["logic", "Logic"],
        ["vertical", "Tree"],
        ["orgchart", "Org Chart"],
        ["flowchart", "Flowchart"],
        ["timeline", "Timeline"],
        ["fishbone", "Fishbone"],
        ["columns", "Columns"]
      ];
      for (const [val, label] of layouts) {
        sub.addItem((it) =>
          it
            .setTitle(label)
            .setChecked(this.doc.layout === val)
            .onClick(() => {
              this.commitChange(() => {
                this.doc.layout = val;
              });
              this.zoomToFit();
            })
        );
      }
    });

    this.addMenuSubmenu(menu, "Theme", "palette", (sub) => {
      for (const t of Object.values(THEMES)) {
        sub.addItem((it) =>
          it
            .setTitle(t.name)
            .setChecked(this.doc.theme === t.id)
            .onClick(() => {
              this.commitChange(() => {
                this.doc.theme = t.id;
              });
            })
        );
      }
    });

    this.addMenuSubmenu(menu, "Canvas Background", "paint-bucket", (sub) => {
      sub.addItem((it) =>
        it
          .setTitle("Auto (Theme Default)")
          .setChecked(!this.doc.backgroundColor)
          .onClick(() => {
            this.commitChange(() => {
              this.doc.backgroundColor = undefined;
            });
          })
      );
      const bgPresets: Array<[string, string]> = [
        ["#ffffff", "Pure White"],
        ["#fbfbfa", "Soft Paper"],
        ["#faf6f0", "Warm Cream"],
        ["#f4f7f5", "Soft Sage"],
        ["#f2f6fb", "Pale Blue"],
        ["#f8f4fa", "Soft Lavender"],
        ["#1e2026", "Charcoal"],
        ["#15171c", "Obsidian Dark"],
        ["#0f172a", "Midnight Slate"],
        ["#000000", "Pure Black"]
      ];
      for (const [hex, label] of bgPresets) {
        sub.addItem((it) =>
          it
            .setTitle(label)
            .setChecked(this.doc.backgroundColor?.toLowerCase() === hex)
            .onClick(() => {
              this.commitChange(() => {
                this.doc.backgroundColor = hex;
              });
            })
        );
      }
      const isCustomBg =
        Boolean(this.doc.backgroundColor) &&
        !bgPresets.some(([hex]) => hex === this.doc.backgroundColor?.toLowerCase());
      sub.addSeparator();
      sub.addItem((it) =>
        it
          .setTitle("Custom Color…")
          .setChecked(isCustomBg)
          .onClick(() => {
            const cur = this.doc.backgroundColor || (this.isDarkMode() ? "#15171c" : "#fbfbfa");
            this.openNativeColorPicker(cur, (hex) => {
              this.commitChange(() => {
                this.doc.backgroundColor = hex;
              });
            });
          })
      );
    });

    menu.addSeparator();
    const docHasCompletedTasks =
      this.isHideCompletedTasks() ||
      this.doc.roots.some(
        (r) => (r.isTask && r.taskChecked) || this.getDescendantTaskStats(r).done > 0
      );
    if (docHasCompletedTasks) {
      const hidingCompleted = this.isHideCompletedTasks();
      menu.addItem((item) =>
        item
          .setTitle(hidingCompleted ? "Show Completed Tasks" : "Hide Completed Tasks")
          .setIcon("check-circle-2")
          .onClick(() => {
            this.commitChange(() => {
              this.doc.hideCompletedTasks = !hidingCompleted;
              for (const r of this.doc.roots) {
                r.hideCompletedTasks = undefined;
              }
            });
            if (this.viewPopoverOpen) this.renderViewPopover();
          })
      );
    }
    menu.addItem((item) =>
      item
        .setTitle("Select All Nodes")
        .setIcon("check-square")
        .onClick(() => this.selectAllNodes())
    );
    menu.addItem((item) =>
      item
        .setTitle("Center Map")
        .setIcon("crosshair")
        .onClick(() => this.centerView())
    );
    menu.addItem((item) =>
      item
        .setTitle("Zoom to Fit")
        .setIcon("maximize-2")
        .onClick(() => this.zoomToFit())
    );
    menu.addItem((item) =>
      item
        .setTitle("Reorganize Layout")
        .setIcon("layout-grid")
        .onClick(() => this.reorganizeAll())
    );
    menu.addItem((item) =>
      item
        .setTitle("Standardize Mind Map")
        .setIcon("wand-2")
        .onClick(() => {
          void (async () => {
            const changed = this.standardizeCurrentMap();
            await this.flushSave();
            await this.save();
            new Notice(
              changed > 0
                ? `Standardized ${changed} ${changed === 1 ? "node" : "nodes"}.`
                : "Mind map is already standardized."
            );
          })();
        })
    );
    this.showMenuAt(menu, pos.clientX, pos.clientY);
  }

  private openNodeContextMenu(
    pos: { clientX: number; clientY: number },
    box: LayoutNodeBox
  ): void {
    if (!this.selectedNodeIds.has(box.node.id)) {
      this.selectOnly(box.node.id);
      this.renderAll();
    }
    const found = this.findNodeAndParent(box.node.id);
    if (!found) return;
    const isRoot = !found.parent;
    const targets = this.getSelectedNodes();
    const isMulti = targets.length > 1;
    const activeShape = !isMulti ? this.resolveShape(box) : null;

    const namedColors: Array<[string, string]> = [
      ["#e05a47", "Coral Red"],
      ["#e8913a", "Orange"],
      ["#eab308", "Amber"],
      ["#3da35d", "Green"],
      ["#1b9aaa", "Teal"],
      ["#2b8cbe", "Blue"],
      ["#6366f1", "Indigo"],
      ["#8b5cf6", "Purple"],
      ["#d64f8a", "Pink"],
      ["#64748b", "Slate"],
      ["#1e293b", "Dark Navy"],
      ["#ffffff", "White"]
    ];

    const menu = new Menu();

    if (!isMulti) {
      menu.addItem((item) =>
        item
          .setTitle("Add Child Node")
          .setIcon("plus")
          .onClick(() => this.addChildToNode(box.node.id))
      );
      if (!isRoot) {
        menu.addItem((item) =>
          item
            .setTitle("Add Sibling Node")
            .setIcon("corner-down-right")
            .onClick(() => {
              this.selectOnly(box.node.id);
              this.addSiblingToSelected();
            })
        );
      }
      menu.addItem((item) =>
        item
          .setTitle("Edit Text")
          .setIcon("pencil")
          .onClick(() => this.startEditing(box.node.id))
      );
      if (!isRoot) {
        menu.addItem((item) =>
          item
            .setTitle("Collapse")
            .setIcon("eye-off")
            .onClick(() => this.collapseSelectedNodes())
        );
        if (found.parent && found.parent.children.length > 1) {
          menu.addItem((item) =>
            item
              .setTitle("Focus")
              .setIcon("focus")
              .onClick(() => this.focusSelectedNodes())
          );
        }
      }
      if (isDesktopAiAvailable()) {
        menu.addItem((item) =>
          item
            .setTitle("Expand with AI")
            .setIcon("sparkles")
            .onClick(() => {
              const cleanLabel = box.node.text.replace(/\*\*/g, "").trim() || "node";
              void this.runAiInBackground(
                box.node,
                "Brainstorm 5 concise, distinct child ideas to expand this topic based on the full document.",
                "expand",
                `ideas for "${cleanLabel.slice(0, 28)}"`
              );
            })
        );
        menu.addItem((item) =>
          item
            .setTitle("AI Prompt…")
            .setIcon("message-square")
            .onClick(() => {
              this.aiSelectedSkillId = "";
              this.openAiBar(true, box.node.id);
            })
        );
      }
      menu.addSeparator();
    } else {
      const collapsibleCount = targets.filter((n) => Boolean(this.findNodeAndParent(n.id)?.parent)).length;
      if (collapsibleCount > 0) {
        menu.addItem((item) =>
          item
            .setTitle("Collapse")
            .setIcon("eye-off")
            .onClick(() => this.collapseSelectedNodes())
        );
        menu.addItem((item) =>
          item
            .setTitle("Focus")
            .setIcon("focus")
            .onClick(() => this.focusSelectedNodes())
        );
        menu.addSeparator();
      }
    }

    // Streamlined Style Submenus (apply to all selected nodes)
    this.addMenuSubmenu(menu, "Shape", "shapes", (sub) => {
      for (const s of NODE_SHAPES) {
        sub.addItem((it) =>
          it
            .setTitle(s.label)
            .setChecked(activeShape === s.id)
            .onClick(() => {
              this.commitChange(() => {
                for (const n of targets) n.style.shape = s.id;
              });
            })
        );
      }
    });

    if (isMulti) {
      this.addMenuSubmenu(menu, "Size", "maximize-2", (sub) => {
        sub.addItem((it) =>
          it
            .setTitle("Match Clicked Node")
            .setIcon("scan")
            .onClick(() => this.matchSelectedNodeSizes(targets, "reference", box))
        );
        sub.addItem((it) =>
          it
            .setTitle("Match Largest")
            .setIcon("maximize-2")
            .onClick(() => this.matchSelectedNodeSizes(targets, "largest"))
        );
        sub.addItem((it) =>
          it
            .setTitle("Match Smallest")
            .setIcon("minimize-2")
            .onClick(() => this.matchSelectedNodeSizes(targets, "smallest"))
        );
        sub.addItem((it) =>
          it
            .setTitle("Match Width")
            .setIcon("move-horizontal")
            .onClick(() => this.matchSelectedNodeSizes(targets, "width"))
        );
        sub.addItem((it) =>
          it
            .setTitle("Match Height")
            .setIcon("move-vertical")
            .onClick(() => this.matchSelectedNodeSizes(targets, "height"))
        );
        sub.addSeparator();
        sub.addItem((it) =>
          it
            .setTitle("Reset Size")
            .setIcon("rotate-ccw")
            .onClick(() => this.matchSelectedNodeSizes(targets, "reset"))
        );
      });
    }

    this.addMenuSubmenu(menu, "Branch Color", "palette", (sub) => {
      sub.addItem((it) =>
        it
          .setTitle("Auto (Theme Default)")
          .setChecked(!isMulti && !box.node.style.branchColor)
          .onClick(() => {
            this.commitChange(() => {
              for (const n of targets) n.style.branchColor = undefined;
            });
          })
      );
      for (const [hex, label] of namedColors) {
        sub.addItem((it) =>
          it
            .setTitle(label)
            .setChecked(!isMulti && box.node.style.branchColor === hex)
            .onClick(() => {
              this.commitChange(() => {
                for (const n of targets) n.style.branchColor = hex;
              });
            })
        );
      }
      const isCustomBranch =
        !isMulti &&
        Boolean(box.node.style.branchColor) &&
        !namedColors.some(([hex]) => hex.toLowerCase() === box.node.style.branchColor?.toLowerCase());
      sub.addSeparator();
      sub.addItem((it) =>
        it
          .setTitle("Custom Color…")
          .setChecked(isCustomBranch)
          .onClick(() => {
            this.openNativeColorPicker(box.node.style.branchColor || box.color, (hex) => {
              this.commitChange(() => {
                for (const n of targets) {
                  const targetStyle = n.style;
                  targetStyle.branchColor = hex;
                }
              });
            });
          })
      );
    });

    this.addMenuSubmenu(menu, "Fill Color", "paint-bucket", (sub) => {
      sub.addItem((it) =>
        it
          .setTitle("Auto (Theme Default)")
          .setChecked(!isMulti && !box.node.style.fillColor)
          .onClick(() => {
            this.commitChange(() => {
              for (const n of targets) n.style.fillColor = undefined;
            });
          })
      );
      for (const [hex, label] of namedColors) {
        sub.addItem((it) =>
          it
            .setTitle(label)
            .setChecked(!isMulti && box.node.style.fillColor === hex)
            .onClick(() => {
              this.commitChange(() => {
                for (const n of targets) n.style.fillColor = hex;
              });
            })
        );
      }
      const isCustomFill =
        !isMulti &&
        Boolean(box.node.style.fillColor) &&
        !namedColors.some(([hex]) => hex.toLowerCase() === box.node.style.fillColor?.toLowerCase());
      sub.addSeparator();
      sub.addItem((it) =>
        it
          .setTitle("Custom Color…")
          .setChecked(isCustomFill)
          .onClick(() => {
            this.openNativeColorPicker(box.node.style.fillColor || box.color, (hex) => {
              this.commitChange(() => {
                for (const n of targets) {
                  const targetStyle = n.style;
                  targetStyle.fillColor = hex;
                  targetStyle.fillMode = "solid";
                }
              });
            });
          })
      );
    });

    menu.addItem((item) =>
      item
        .setTitle("Display…")
        .setIcon("eye")
        .onClick(() => {
          this.openDisplayChecklistPopover(pos, targets, box);
        })
    );

    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Icon / Emoji…")
        .setIcon("smile")
        .onClick(() => {
          const existing = box.node.style.sticker;
          const modal = new NodeIconModal(this.app, {
            nodeLabel: isMulti ? `${targets.length} Nodes` : box.node.text,
            branchColor: box.color,
            initialType: existing?.type,
            initialValue: existing?.value,
            initialColor: existing?.type === "lucide" ? existing.color : undefined,
            onConfirm: (res) => {
              this.commitChange(() => {
                for (const n of targets) {
                  const targetStyle = n.style;
                  if (!res) {
                    targetStyle.sticker = undefined;
                  } else {
                    targetStyle.sticker = {
                      type: res.type,
                      value: res.value,
                      color: res.type === "lucide" ? res.color : undefined,
                      size: targetStyle.sticker?.size ?? (res.type === "emoji" ? 28 : 24),
                      position: targetStyle.sticker?.position ?? "above",
                      hideText: targetStyle.sticker?.hideText || undefined
                    };
                  }
                }
              });
            }
          });
          modal.open();
        })
    );

    const taskableMenuTargets = targets.filter((n) =>
      Boolean(this.findNodeAndParent(n.id)?.parent)
    );
    if (taskableMenuTargets.length > 0) {
      const allTasks = taskableMenuTargets.every((n) => n.isTask);
      menu.addItem((item) =>
        item
          .setTitle(allTasks ? "Remove Task" : "Convert to Task")
          .setIcon("check-square")
          .onClick(() => {
            this.commitChange(() => {
              const nextVal = !allTasks;
              for (const n of taskableMenuTargets) {
                n.isTask = nextVal || undefined;
                if (nextVal) {
                  n.origin = "list";
                  n.headingLevel = undefined;
                } else {
                  n.taskChecked = undefined;
                }
              }
            });
          })
      );
    }

    menu.addItem((item) =>
      item
        .setTitle("Edit Style…")
        .setIcon("sliders-horizontal")
        .onClick(() => {
          this.viewPopoverTab = "node";
          this.viewPopoverOpen = true;
          this.renderViewPopover();
          this.renderFloatingActions();
        })
    );

    if (!isMulti) {
      menu.addItem((item) =>
        item
          .setTitle("Connect To…")
          .setIcon("spline")
          .onClick(() => {
            this.connectSourceId = box.node.id;
            this.renderAll();
          })
      );
      if (box.node.children.length > 0) {
        const isFoldedNow = box.hiddenCount > 0;
        menu.addItem((item) =>
          item
            .setTitle(isFoldedNow ? `Expand Branch (${box.hiddenCount})` : "Collapse Branch")
            .setIcon(isFoldedNow ? "chevrons-up-down" : "chevrons-down-up")
            .onClick(() => {
              this.toggleBranchFold(box);
            })
        );
      }
      if (!isRoot) {
        menu.addItem((item) =>
          item
            .setTitle("Detach as Root")
            .setIcon("ungroup")
            .onClick(() => this.detachNodeAsRoot(box.node.id))
        );
      }
    }

    const anyMoved = targets.some((n) => n.manualOffset);
    if (anyMoved) {
      menu.addItem((item) =>
        item
          .setTitle("Reset Position")
          .setIcon("rotate-ccw")
          .onClick(() => {
            this.commitChange(() => {
              for (const n of targets) n.manualOffset = undefined;
            });
          })
      );
    }

    const anyResized = !isMulti && Boolean(box.node.style.customWidth || box.node.style.customHeight);
    if (anyResized) {
      menu.addItem((item) =>
        item
          .setTitle("Reset Size")
          .setIcon("minimize-2")
          .onClick(() => {
            this.commitChange(() => {
              box.node.style.customWidth = undefined;
              box.node.style.customHeight = undefined;
            });
          })
      );
    }

    if (!isRoot || this.doc.roots.length > 1 || isMulti) {
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle(isMulti ? `Delete ${targets.length} Nodes` : "Delete Node")
          .setIcon("trash-2")
          .onClick(() => this.deleteSelectedNodes())
      );
    }
    this.showMenuAt(menu, pos.clientX, pos.clientY);
  }

  // ==================== TREE OPERATIONS ====================

  private addNewRootAt(worldX?: number, worldY?: number): void {
    const hasExplicitPos = worldX !== undefined && worldY !== undefined;
    const newRoot: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Topic",
      origin: "heading",
      headingLevel: 1,
      rootPosition: hasExplicitPos ? { x: worldX, y: worldY } : undefined,
      style: {},
      children: []
    };

    this.commitChange(() => {
      this.doc.roots.push(newRoot);
      this.selectOnly(newRoot.id);
    });
    this.panToNode(newRoot.id);
    this.startEditing(newRoot.id);
  }

  private addChildToSelected(): void {
    const parentId = this.selectedNodeId ?? this.doc.roots[0]?.id;
    if (!parentId) return;
    this.addChildToNode(parentId);
  }

  private findLastVisibleChild(parent: MindNode): MindNode | null {
    const hideCompleted = this.isHideCompletedTasksForNode(parent.id);
    for (let i = parent.children.length - 1; i >= 0; i--) {
      const c = parent.children[i];
      if (c.hidden) continue;
      if (hideCompleted && isNodeHiddenByCompletedFilter(c, false, this.completingNodeIds)) {
        continue;
      }
      return c;
    }
    return parent.children.length > 0 ? parent.children[parent.children.length - 1] : null;
  }

  private pickStructuralStyle(sample: MindNode): NodeStyle {
    const out: NodeStyle = {};
    if (sample.style.shape) out.shape = sample.style.shape;
    if (sample.style.fillMode) out.fillMode = sample.style.fillMode;
    if (sample.style.lineStyle) out.lineStyle = sample.style.lineStyle;
    if (sample.style.borderWeight) out.borderWeight = sample.style.borderWeight;
    if (sample.style.hideBorder) out.hideBorder = true;
    return out;
  }

  private inferChildStyle(parent: MindNode, isRootParent: boolean): NodeStyle {
    const refSibling = this.findLastVisibleChild(parent);
    if (refSibling) {
      return this.pickStructuralStyle(refSibling);
    }
    if (!isRootParent && parent.style.shape === "line") {
      return { shape: "line" };
    }
    return {};
  }

  private inferChildMarkdownFormat(
    parent: MindNode
  ): Pick<MindNode, "origin" | "headingLevel" | "isTask" | "taskChecked" | "listStyle"> {
    const mirror = (
      sample: MindNode
    ): Pick<MindNode, "origin" | "headingLevel" | "isTask" | "taskChecked" | "listStyle"> => ({
      origin: sample.origin,
      headingLevel: sample.origin === "heading" ? sample.headingLevel : undefined,
      isTask: sample.isTask || undefined,
      taskChecked: sample.isTask ? false : undefined,
      listStyle: !sample.isTask && sample.listStyle === "ordered" ? "ordered" : undefined
    });

    // 1. Match existing siblings under this parent (last visible child wins)
    const refSibling = this.findLastVisibleChild(parent);
    if (refSibling) {
      return mirror(refSibling);
    }

    // 2. Inherit parent's own task or ordered list style
    if (parent.isTask) {
      return { origin: "list", isTask: true, taskChecked: false };
    }
    if (parent.origin === "list" && parent.listStyle === "ordered") {
      return { origin: "list", listStyle: "ordered" };
    }

    // 3. Default new children to clean bullets (tasks & headings still copy siblings above)
    return { origin: "list" };
  }

  private addChildToNode(
    parentId: string,
    side?: "left" | "right",
    dropWorldPos?: { x: number; y: number }
  ): void {
    const found = this.findNodeAndParent(parentId);
    if (!found) return;

    const isRootParent = this.doc.roots.some((r) => r.id === parentId);
    const inferred = this.inferChildMarkdownFormat(found.node);
    const newNode: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Idea",
      ...inferred,
      side: isRootParent && this.isBalancedLayout() ? side : undefined,
      style: this.inferChildStyle(found.node, isRootParent),
      children: []
    };

    const parentBox = this.boxMap.get(parentId);
    const isDepthClipped = Boolean(
      this.doc.maxDepth &&
        this.doc.maxDepth > 0 &&
        parentBox &&
        parentBox.depth + 1 >= this.doc.maxDepth &&
        !this.expandedOverrideIds.has(parentId)
    );

    this.commitChange(() => {
      if (isRootParent && this.isBalancedLayout() && side) {
        found.node.children.forEach((child, cIdx) => {
          if (!child.side) {
            child.side = cIdx % 2 === 0 ? "right" : "left";
          }
        });
      }
      if ((found.node.collapsed || isDepthClipped) && found.node.children.length > 0) {
        for (const existingChild of found.node.children) {
          existingChild.hidden = true;
        }
      }
      if (isDepthClipped) {
        this.materializeMaxDepthIntoCollapsed();
      }
      found.node.collapsed = false;
      found.node.children.push(newNode);
      if (dropWorldPos) {
        const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
        const tempLayout = computeLayout(
          this.doc,
          theme,
          this.expandedOverrideIds,
          this.isHideCompletedTasks(),
          this.isShowBranchCounts()
        );
        const autoBox = tempLayout.boxMap.get(newNode.id);
        if (autoBox) {
          newNode.manualOffset = {
            dx: dropWorldPos.x - autoBox.x,
            dy: dropWorldPos.y - autoBox.y
          };
        }
      }
      this.selectOnly(newNode.id);
    });
    this.startEditing(newNode.id);
  }

  private addSiblingToSelected(): void {
    if (!this.selectedNodeId) {
      this.addChildToSelected();
      return;
    }
    const found = this.findNodeAndParent(this.selectedNodeId);
    if (!found) return;

    if (!found.parent) {
      this.addChildToSelected();
      return;
    }

    const parent = found.parent;
    const isDirectChildOfRoot = this.doc.roots.some((r) => r.id === parent.id);
    const curBox = this.boxMap.get(found.node.id);
    const targetSide: "left" | "right" | undefined =
      isDirectChildOfRoot && this.isBalancedLayout()
        ? found.node.side ?? (curBox?.side === "left" ? "left" : "right")
        : found.node.side;

    const idx = parent.children.findIndex((c) => c.id === found.node.id);
    const newNode: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Idea",
      origin: found.node.origin,
      headingLevel: found.node.headingLevel,
      isTask: found.node.isTask,
      taskChecked: found.node.isTask ? false : undefined,
      listStyle: found.node.listStyle,
      side: targetSide,
      style: this.pickStructuralStyle(found.node),
      children: []
    };

    this.commitChange(() => {
      if (isDirectChildOfRoot && this.isBalancedLayout()) {
        parent.children.forEach((child, cIdx) => {
          if (!child.side) {
            child.side = cIdx % 2 === 0 ? "right" : "left";
          }
        });
      }
      parent.children.splice(idx + 1, 0, newNode);
      this.selectOnly(newNode.id);
    });
    this.startEditing(newNode.id);
  }

  private deleteSelectedNodes(): void {
    const idsToDelete = Array.from(this.selectedNodeIds);
    if (idsToDelete.length === 0 && this.selectedNodeId) {
      idsToDelete.push(this.selectedNodeId);
    }
    if (idsToDelete.length === 0) return;

    this.commitChange(() => {
      let nextSelect: string | null = null;
      for (const id of idsToDelete) {
        const found = this.findNodeAndParent(id);
        if (!found) continue;
        if (!found.parent) {
          if (this.doc.roots.length > 1) {
            this.doc.roots = this.doc.roots.filter((r) => r.id !== id);
            nextSelect = this.doc.roots[0]?.id ?? null;
          }
        } else {
          found.parent.children = found.parent.children.filter((c) => c.id !== id);
          nextSelect = found.parent.id;
        }
      }
      this.selectOnly(nextSelect ?? this.doc.roots[0]?.id ?? null);
    });
  }

  private reparentNodes(nodeIds: string[], newParentId: string): void {
    const target = this.findNodeAndParent(newParentId);
    if (!target || nodeIds.length === 0) return;

    const valid = nodeIds
      .map((id) => this.findNodeAndParent(id))
      .filter(
        (f): f is NonNullable<typeof f> =>
          Boolean(
            f &&
              f.parent &&
              f.node.id !== newParentId &&
              f.parent.id !== newParentId &&
              !this.isDescendant(f.node.id, newParentId)
          )
      );
    if (valid.length === 0) return;

    this.commitChange(() => {
      target.node.collapsed = false;
      for (const found of valid) {
        found.parent!.children = found.parent!.children.filter((c) => c.id !== found.node.id);
        found.node.manualOffset = undefined;
        found.node.side = undefined;
        target.node.children.push(found.node);
      }
    });
  }

  private detachNodeAsRoot(nodeId: string): void {
    const found = this.findNodeAndParent(nodeId);
    const box = this.boxMap.get(nodeId);
    if (!found || !found.parent || !box) return;

    this.commitChange(() => {
      found.parent!.children = found.parent!.children.filter((c) => c.id !== nodeId);
      found.node.origin = "heading";
      found.node.headingLevel = 1;
      found.node.manualOffset = undefined;
      found.node.rootPosition = { x: box.x, y: box.y };
      this.doc.roots.push(found.node);
    });
  }

  private reorganizeAll(): void {
    const clearOverrides = (n: MindNode) => {
      n.manualOffset = undefined;
      n.style.customWidth = undefined;
      n.style.customHeight = undefined;
      for (const c of n.children) clearOverrides(c);
    };
    this.commitChange(() => {
      for (const r of this.doc.roots) {
        r.rootPosition = undefined;
        if (this.isBalancedLayout()) {
          for (const c of r.children) {
            c.side = undefined;
          }
        }
        clearOverrides(r);
      }
    });
    this.zoomToFit();
  }

  private startEditing(nodeId: string): void {
    this.clearLongPress();
    this.selectOnly(nodeId);
    this.editingNodeId = nodeId;
    this.renderAll();
  }

  private finishEditing(nodeId: string, newText: string, fromBlur = false): void {
    const found = this.findNodeAndParent(nodeId);
    this.editingNodeId = null;
    const trimmed = newText.trim();
    const changed = Boolean(found && trimmed && trimmed !== found.node.text);
    const previousText = found ? found.node.text : "";
    const isPrimaryRoot = Boolean(found && this.doc.roots[0]?.id === found.node.id);

    if (fromBlur) {
      if (changed && found) {
        this.commitChange(() => {
          found.node.text = trimmed;
          if (this.shouldAutoStandardizeCurrentFile()) {
            standardizeDocument(this.doc, this.plugin.settings);
          }
        }, false);
        if (isPrimaryRoot) {
          void this.renameFileForRoot(found.node.text, previousText);
        }
      }
      const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
      const layoutRes = computeLayout(
        this.doc,
        theme,
        this.expandedOverrideIds,
        this.isHideCompletedTasks(),
        this.isShowBranchCounts()
      );
      this.boxes = layoutRes.boxes;
      this.boxMap = layoutRes.boxMap;
      this.renderCanvas(theme);
      this.renderTouchBar();
    this.renderAiBar();
      if (this.showOutline) {
        this.renderOutline();
      }
      return;
    }

    if (changed && found) {
      this.commitChange(() => {
        found.node.text = trimmed;
        if (this.shouldAutoStandardizeCurrentFile()) {
          standardizeDocument(this.doc, this.plugin.settings);
        }
      });
      if (isPrimaryRoot) {
        void this.renameFileForRoot(found.node.text, previousText);
      }
    } else {
      this.renderAll();
    }
    this.stageEl.focus({ preventScroll: true });
  }

  private async renameFileForRoot(newTitle: string, previousTitle?: string): Promise<void> {
    const file = this.file;
    if (!file) return;

    // Smart Guard: never auto-rename multi-root maps, and only auto-rename when
    // the file still has a placeholder name ("Untitled*") or previously matched the root text.
    if (this.doc.roots.length !== 1) return;

    const sanitizeName = (raw: string): string =>
      raw
        .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, "$2$1")
        .replace(/[\\/:*?"<>|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "")
        .trim();

    const currentBase = file.basename.trim();
    const isPlaceholder = /^(untitled|mind map|new mind map)(\s+\d+)?$/i.test(currentBase);
    const prevSanitized = previousTitle ? sanitizeName(previousTitle) : "";
    const wasSynced = Boolean(
      prevSanitized && prevSanitized.toLowerCase() === currentBase.toLowerCase()
    );
    if (!isPlaceholder && !wasSynced) return;

    const sanitized = sanitizeName(newTitle);
    if (!sanitized || sanitized === file.basename) return;

    const parentPath =
      file.parent?.path && file.parent.path !== "/" ? file.parent.path : "";
    const ext = file.extension || "md";
    const targetPath = parentPath
      ? `${parentPath}/${sanitized}.${ext}`
      : `${sanitized}.${ext}`;

    const existing = this.app.vault.getAbstractFileByPath(targetPath);
    if (existing && existing !== file) {
      new Notice(`Could not rename file: "${sanitized}.${ext}" already exists.`, 0);
      return;
    }

    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    this.isDirty = false;
    this.isSavingInternally = true;
    try {
      await this.save();
      await this.app.fileManager.renameFile(file, targetPath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      new Notice(`Could not rename file: ${msg}`, 0);
    } finally {
      window.setTimeout(() => {
        this.isSavingInternally = false;
      }, 150);
    }
  }

  private undo(): void {
    const prev = this.history.undo(this.doc);
    if (!prev) return;
    this.doc = prev;
    this.scheduleSave();
    this.renderAll();
  }

  private redo(): void {
    const next = this.history.redo(this.doc);
    if (!next) return;
    this.doc = next;
    this.scheduleSave();
    this.renderAll();
  }

  private navigateByArrow(key: string): void {
    if (!this.selectedNodeId) {
      if (this.doc.roots[0]) {
        this.selectOnly(this.doc.roots[0].id);
        this.renderAll();
      }
      return;
    }
    const cur = this.boxMap.get(this.selectedNodeId);
    if (!cur) return;

    let best: LayoutNodeBox | null = null;
    let bestScore = Infinity;

    for (const candidate of this.boxes) {
      if (candidate.node.id === cur.node.id) continue;
      const dx = candidate.x - cur.x;
      const dy = candidate.y - cur.y;

      if (key === "ArrowRight" && dx <= 15) continue;
      if (key === "ArrowLeft" && dx >= -15) continue;
      if (key === "ArrowDown" && dy <= 10) continue;
      if (key === "ArrowUp" && dy >= -10) continue;

      const primary = key === "ArrowLeft" || key === "ArrowRight" ? Math.abs(dx) : Math.abs(dy);
      const secondary = key === "ArrowLeft" || key === "ArrowRight" ? Math.abs(dy) : Math.abs(dx);
      const score = primary + secondary * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) {
      this.selectOnly(best.node.id);
      this.renderAll();
    }
  }

  // ==================== VIEWPORT HELPERS ====================

  private updateTransform(): void {
    if (!this.worldEl) return;
    this.worldEl.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
  }

  private setZoom(nextZoom: number): void {
    const rect = this.stageEl.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const clamped = Math.min(2.6, Math.max(0.25, nextZoom));
    const ratio = clamped / this.zoom;
    this.panX = cx - (cx - this.panX) * ratio;
    this.panY = cy - (cy - this.panY) * ratio;
    this.zoom = clamped;
    this.updateTransform();
    this.updatePopoverZoomText();
  }

  private zoomToFit(maxZoom = 2.4): void {
    if (this.boxes.length === 0) return;
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of this.boxes) {
      const badgePad = b.hiddenCount > 0 ? 32 : 0;
      const leftPad = b.side === "left" ? badgePad : 0;
      const rightPad = b.side !== "left" ? badgePad : 0;
      minX = Math.min(minX, b.x - b.width / 2 - leftPad);
      maxX = Math.max(maxX, b.x + b.width / 2 + rightPad);
      minY = Math.min(minY, b.y - b.height / 2);
      maxY = Math.max(maxY, b.y + b.height / 2);
    }

    const contentW = Math.max(120, maxX - minX);
    const contentH = Math.max(120, maxY - minY);
    const padX = 48;
    const padY = 56;
    const scaleX = Math.max(40, rect.width - padX * 2) / contentW;
    const scaleY = Math.max(40, rect.height - padY * 2) / contentH;
    this.zoom = Math.min(maxZoom, Math.max(0.25, Math.min(scaleX, scaleY)));

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    this.panX = rect.width / 2 - centerX * this.zoom;
    this.panY = rect.height / 2 - centerY * this.zoom;

    this.updateTransform();
    this.updatePopoverZoomText();
  }

  private centerView(): void {
    if (this.boxes.length === 0) return;
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const b of this.boxes) {
      minX = Math.min(minX, b.x - b.width / 2);
      maxX = Math.max(maxX, b.x + b.width / 2);
      minY = Math.min(minY, b.y - b.height / 2);
      maxY = Math.max(maxY, b.y + b.height / 2);
    }

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    this.panX = rect.width / 2 - centerX * this.zoom;
    this.panY = rect.height / 2 - centerY * this.zoom;
    this.updateTransform();
  }

  private isWholeMapVisible(): boolean {
    if (this.boxes.length === 0) return true;
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return true;
    for (const b of this.boxes) {
      const left = (b.x - b.width / 2) * this.zoom + this.panX;
      const right = (b.x + b.width / 2) * this.zoom + this.panX;
      const top = (b.y - b.height / 2) * this.zoom + this.panY;
      const bottom = (b.y + b.height / 2) * this.zoom + this.panY;
      if (left < 0 || right > rect.width || top < 0 || bottom > rect.height) {
        return false;
      }
    }
    return true;
  }

  private panToNode(nodeId: string): void {
    const box = this.boxMap.get(nodeId);
    if (!box) return;
    const rect = this.stageEl.getBoundingClientRect();
    this.panX = rect.width / 2 - box.x * this.zoom;
    this.panY = rect.height / 2 - box.y * this.zoom;
    this.updateTransform();
  }
}

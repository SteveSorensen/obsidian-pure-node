import { Menu, MenuItem, Notice, TFile, TextFileView, WorkspaceLeaf, setIcon } from "obsidian";
import type PureNodePlugin from "./main";
import {
  BranchLineStyle,
  LayoutMode,
  LayoutNodeBox,
  MapColorScheme,
  MindMapDocument,
  MindNode,
  NodeFillMode,
  NodeShape,
  ThemeId
} from "./types";
import {
  assignMetaKeys,
  createNodeId,
  parseMarkdownToDocument,
  serializeDocumentToMarkdown
} from "./parser";
import { standardizeDocument } from "./standardizer";
import {
  computeLayout,
  getDocumentMaxDepth,
  isNodeHiddenByCompletedFilter
} from "./layout";
import {
  NODE_SHAPES,
  appendLayoutIconSvg,
  buildBraceGroupPath,
  buildBranchPath,
  buildConnectionPath,
  buildHorizontalOrthogonalBranchPath,
  buildNodeShapePath,
  buildOrthogonalBranchPath,
  buildOrthogonalConnectionPath,
  appendShapePreviewSvg
} from "./shapes";
import { THEMES, getThemeVariant } from "./themes";
import { HistoryStack } from "./history";
import { AiNodeDraft, isDesktopAiAvailable } from "./ai";
import { PureNodeAiModal } from "./aiModal";

export const VIEW_TYPE_PURE_NODE = "pure-node-view";

const SVG_NS = "http://www.w3.org/2000/svg";

export class PureNodeView extends TextFileView {
  private plugin: PureNodePlugin;
  private doc: MindMapDocument;
  private history = new HistoryStack(60);
  private bodyThemeObserver: MutationObserver | null = null;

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
  private focusMode = false;
  private zenMode = false;
  private selectMode = false;
  private showOutline = false;
  private viewPopoverOpen = false;
  private layoutDropdownOpen = false;
  private viewPopoverTab: "map" | "node" = "map";
  private expandedOverrideIds = new Set<string>();
  private connectSourceId: string | null = null;

  // Layout cache
  private boxes: LayoutNodeBox[] = [];
  private boxMap = new Map<string, LayoutNodeBox>();

  // DOM refs
  private rootEl!: HTMLDivElement;
  private workspaceEl!: HTMLDivElement;
  private outlineEl!: HTMLDivElement;
  private outlineResizerEl!: HTMLDivElement;
  private leftEdgeToggleEl!: HTMLButtonElement;
  private stageEl!: HTMLDivElement;
  private worldEl!: HTMLDivElement;
  private svgEl!: SVGSVGElement;
  private htmlLayerEl!: HTMLDivElement;
  private floatingActionsEl!: HTMLDivElement;
  private viewPopoverEl!: HTMLDivElement;
  private touchBarEl!: HTMLDivElement;
  private bannerEl!: HTMLDivElement;
  private zenExitBtnEl!: HTMLButtonElement;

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
        startW: number;
        startH: number;
        keepSquare: boolean;
        moved: boolean;
      }
    | null = null;

  private isSavingInternally = false;
  private isDirty = false;
  private saveTimer: number | null = null;
  private longPressTimer: number | null = null;
  private lastTouchTap: { nodeId: string; time: number } | null = null;
  private activeMenu: Menu | null = null;
  private lastMenuOpenTime = 0;
  private activeTouchPointers = new Map<number, { x: number; y: number }>();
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

  public getViewData(): string {
    if (
      this.plugin.settings.autoStandardizeOnSave &&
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
    if (this.isSavingInternally) return;
    this.isDirty = false;
    if (clear) {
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
      this.plugin.settings.autoStandardizeOnSave &&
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
    if (!this.hasFittedOnce) {
      window.requestAnimationFrame(() => {
        this.zoomToFit(1.25);
        this.hasFittedOnce = true;
      });
    }
  }

  public clear(): void {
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
      this.addAction("check-circle-2", "Open in Pure Tasks", (evt) => {
        void (async () => {
          if (!this.file) return;
          await this.flushSave();
          const ptPlugin = pluginsApi?.getPlugin?.("pure-tasks") as
            | { handleOpenFileInPureTasks?: (file: TFile, evt?: MouseEvent) => Promise<void> }
            | undefined;
          if (ptPlugin?.handleOpenFileInPureTasks) {
            await ptPlugin.handleOpenFileInPureTasks(this.file, evt);
          }
        })();
      });
    }

    // Header action to standardize & save immediately (desktop & mobile)
    this.addAction("wand-2", "Standardize Mind Map", () => {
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
    });

    // Header action to switch to Markdown view
    this.addAction("file-text", "Switch to Markdown View", () => {
      void (async () => {
        await this.flushSave();
        await this.save();
        await this.plugin.switchLeafToMarkdown(this.leaf);
      })();
    });

    this.rootEl = this.contentEl.createDiv({ cls: "pn-root" });
    this.bannerEl = this.rootEl.createDiv({ cls: "pn-connect-banner pn-hidden" });
    this.workspaceEl = this.rootEl.createDiv({ cls: "pn-workspace" });
    if (this.plugin.settings.outlineWidth) {
      this.workspaceEl.setCssProps({ "--pn-outline-w": `${this.plugin.settings.outlineWidth}px` });
    }

    this.outlineEl = this.workspaceEl.createDiv({ cls: "pn-outline-panel" });
    this.outlineResizerEl = this.workspaceEl.createDiv({
      cls: "pn-outline-resizer",
      attr: { title: "Drag to resize Outline (double-click to reset)" }
    });
    this.attachOutlineResizer();
    this.leftEdgeToggleEl = this.workspaceEl.createEl("button", {
      cls: "pn-edge-toggle is-left",
      attr: { "aria-label": "Toggle Outline" }
    });
    this.leftEdgeToggleEl.onpointerdown = (e) => e.stopPropagation();
    this.leftEdgeToggleEl.onclick = () => {
      this.showOutline = !this.showOutline;
      this.renderAll();
    };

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
    this.zenExitBtnEl = this.stageEl.createEl("button", {
      cls: "pn-zen-exit-btn",
      text: "Exit Zen (Esc)"
    });
    this.zenExitBtnEl.onpointerdown = (e) => e.stopPropagation();
    this.zenExitBtnEl.onclick = () => {
      this.zenMode = false;
      this.renderAll();
    };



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
    if (this.bodyThemeObserver) {
      this.bodyThemeObserver.disconnect();
      this.bodyThemeObserver = null;
    }
    await this.flushSave();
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
    if (this.doc?.colorScheme === "dark") return true;
    if (this.doc?.colorScheme === "light") return false;
    return document.body.classList.contains("theme-dark");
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
      this.plugin.settings.autoStandardizeOnSave &&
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
      this.requestSave();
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
    if (!this.focusMode || !this.selectedNodeId) return null;
    const set = new Set<string>();
    const addDescendants = (n: MindNode) => {
      set.add(n.id);
      for (const c of n.children) addDescendants(c);
    };
    const found = this.findNodeAndParent(this.selectedNodeId);
    if (!found) return null;
    addDescendants(found.node);
    let curId: string | null = found.parent?.id ?? null;
    while (curId) {
      set.add(curId);
      const p = this.findNodeAndParent(curId);
      curId = p?.parent?.id ?? null;
    }
    return set;
  }

  // ==================== RENDERING ====================

  private toggleBranchFold(box: LayoutNodeBox): void {
    const effectivelyFolded = box.hiddenCount > 0;
    if (effectivelyFolded) {
      const wasCollapsed = Boolean(box.node.collapsed);
      if (this.doc.maxDepth && this.doc.maxDepth > 0 && box.depth + 1 >= this.doc.maxDepth) {
        this.expandedOverrideIds.add(box.node.id);
      }
      if (wasCollapsed) {
        this.commitChange(() => {
          box.node.collapsed = false;
        });
      } else {
        this.renderAll();
      }
    } else if (this.expandedOverrideIds.has(box.node.id)) {
      this.expandedOverrideIds.delete(box.node.id);
      this.renderAll();
    } else {
      this.commitChange(() => {
        box.node.collapsed = true;
      });
    }
  }

  private attachOutlineResizer(): void {
    const resizer = this.outlineResizerEl;
    resizer.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !this.showOutline) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = this.outlineEl.getBoundingClientRect().width || 248;
      let latestW = Math.round(startW);
      this.workspaceEl.addClass("is-resizing-outline");
      resizer.addClass("is-resizing");

      const onMove = (ev: PointerEvent) => {
        const nextW = Math.max(180, Math.min(520, Math.round(startW + (ev.clientX - startX))));
        latestW = nextW;
        this.workspaceEl.setCssProps({ "--pn-outline-w": `${nextW}px` });
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        this.workspaceEl.removeClass("is-resizing-outline");
        resizer.removeClass("is-resizing");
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

  private renderAll(): void {
    if (!this.rootEl) return;
    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    this.stageEl.style.backgroundColor = this.doc.backgroundColor || theme.canvasBg;
    this.stageEl.style.setProperty("--pn-dot-color", theme.canvasDot);
    this.stageEl.toggleClass("pn-no-dots", !this.plugin.settings.showBackgroundDots);
    this.stageEl.toggleClass("pn-hide-counts", this.plugin.settings.showBranchCounts === false);
    this.stageEl.toggleClass("is-select-mode", this.selectMode);
    this.rootEl.toggleClass("is-zen", this.zenMode);
    this.rootEl.toggleClass("is-flat-nodes", Boolean(this.doc.flatStyle));
    this.rootEl.toggleClass("is-canvas-dark", this.isDarkMode());
    this.rootEl.toggleClass("is-canvas-light", !this.isDarkMode());
    this.rootEl.toggleClass("has-outline-open", this.showOutline);

    this.outlineEl.toggleClass("is-collapsed", !this.showOutline);
    this.outlineEl.toggleClass("pn-hide-guides", !this.plugin.settings.showOutlineGuides);
    this.outlineResizerEl.toggleClass("is-collapsed", !this.showOutline);
    const customOutlineBg = this.plugin.settings.outlineColor;
    if (customOutlineBg) {
      this.outlineEl.style.setProperty("--pn-surface-sidebar", customOutlineBg);
      const isDarkOutline = this.getAutoContrastTextColor(customOutlineBg) === "#ffffff";
      this.outlineEl.toggleClass("is-outline-dark", isDarkOutline);
      this.outlineEl.toggleClass("is-outline-light", !isDarkOutline);
    } else {
      this.outlineEl.style.removeProperty("--pn-surface-sidebar");
      this.outlineEl.removeClass("is-outline-dark");
      this.outlineEl.removeClass("is-outline-light");
    }

    const layoutRes = computeLayout(
      this.doc,
      theme,
      this.expandedOverrideIds,
      Boolean(this.plugin.settings.hideCompletedTasks),
      this.plugin.settings.showBranchCounts !== false
    );
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;
    this.rootEl.toggleClass("is-large-map", this.boxes.length > 80);

    this.renderEdgeToggles();
    this.renderFloatingActions();
    this.renderViewPopover();
    this.renderConnectBanner();
    this.renderCanvas(theme);
    this.renderTouchBar();
    this.updatePopoverZoomText();
    if (this.showOutline) {
      this.renderOutline();
    }
    this.updateTransform();
  }

  private renderEdgeToggles(): void {
    this.leftEdgeToggleEl.empty();
    setIcon(this.leftEdgeToggleEl, this.showOutline ? "chevron-left" : "chevron-right");
    this.leftEdgeToggleEl.toggleClass("is-collapsed", !this.showOutline);
    this.leftEdgeToggleEl.setAttribute(
      "title",
      this.showOutline ? "Hide Outline" : "Show Outline"
    );
  }

  private renderFloatingActions(): void {
    this.floatingActionsEl.empty();

    const addBtn = this.floatingActionsEl.createEl("button", {
      cls: `pn-header-icon-btn ${this.connectSourceId ? "is-active" : ""}`,
      attr: { title: "Add Node or Connection", "aria-label": "Add" }
    });
    setIcon(addBtn, "plus-circle");
    addBtn.onclick = (e) => {
      e.stopPropagation();
      this.openAddMenu(addBtn);
    };

    const fitBtn = this.floatingActionsEl.createEl("button", {
      cls: "pn-header-icon-btn",
      attr: { title: "Zoom to Fit (0)", "aria-label": "Zoom to Fit" }
    });
    setIcon(fitBtn, "maximize-2");
    fitBtn.onclick = (e) => {
      e.stopPropagation();
      this.zoomToFit();
    };

    const selectBtn = this.floatingActionsEl.createEl("button", {
      cls: `pn-header-icon-btn ${this.selectMode ? "is-active" : ""}`,
      attr: {
        title: "Box Select Mode (or Shift + Drag anytime)",
        "aria-label": "Box Select Mode"
      }
    });
    setIcon(selectBtn, "box-select");
    selectBtn.onclick = (e) => {
      e.stopPropagation();
      this.selectMode = !this.selectMode;
      this.stageEl.toggleClass("is-select-mode", this.selectMode);
      this.renderFloatingActions();
    };

    const viewBtn = this.floatingActionsEl.createEl("button", {
      cls: `pn-header-icon-btn pn-view-toggle-btn ${
        this.viewPopoverOpen || this.focusMode ? "is-active" : ""
      }`,
      attr: { title: "View & Map Options", "aria-label": "View Options" }
    });
    setIcon(viewBtn, "sliders-horizontal");
    viewBtn.onclick = (e) => {
      e.stopPropagation();
      this.viewPopoverOpen = !this.viewPopoverOpen;
      this.renderViewPopover();
      this.renderFloatingActions();
    };

    if (isDesktopAiAvailable()) {
      const aiBtn = this.floatingActionsEl.createEl("button", {
        cls: "pn-header-icon-btn",
        attr: {
          title: "Pure Node AI Assistant",
          "aria-label": "AI Assistant"
        }
      });
      setIcon(aiBtn, "sparkles");
      aiBtn.onclick = (e) => {
        e.stopPropagation();
        this.openAiModal();
      };
    }
  }

  private openAddMenu(anchorEl: HTMLElement): void {
    const rect = anchorEl.getBoundingClientRect();
    const menu = new Menu();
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
    if (!this.viewPopoverOpen || this.zenMode) {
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
          ["brace", "Brace"],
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
      const currentVal =
        this.doc.maxDepth && this.doc.maxDepth > 0 && this.doc.maxDepth < docMaxLevel
          ? this.doc.maxDepth
          : 0;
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
            this.doc.maxDepth = ch.val > 0 ? ch.val : undefined;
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
    const themeSelectWrap = themeCtrls.createDiv({ cls: "pn-select-wrap" });
    const themeSelect = themeSelectWrap.createEl("select", { cls: "pn-pop-select" });
    for (const t of Object.values(THEMES)) {
      const opt = themeSelect.createEl("option", { value: t.id, text: t.name });
      if (this.doc.theme === t.id) opt.selected = true;
    }
    const themeChev = themeSelectWrap.createSpan({ cls: "pn-select-chev" });
    setIcon(themeChev, "chevron-down");
    themeSelect.onchange = () => {
      this.commitChange(() => {
        this.doc.theme = themeSelect.value as ThemeId;
      });
    };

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
        });
      };
    }

    // Clean single-row Canvas Background color control (matches Pure Tasks Surfaces)
    const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const bgRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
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
    const bgDot = bgControls.createEl("button", {
      cls: "pn-color-dot-btn",
      attr: { type: "button", title: "Pick canvas background color" }
    });
    bgDot.setCssStyles({ backgroundColor: this.doc.backgroundColor || activeTheme.canvasBg });
    const customPicker = bgControls.createEl("input", {
      type: "color",
      cls: "pn-hidden-color-input"
    });
    customPicker.value = /^#[0-9a-f]{6}$/i.test(this.doc.backgroundColor || activeTheme.canvasBg)
      ? (this.doc.backgroundColor || activeTheme.canvasBg)
      : "#ffffff";
    bgDot.onclick = () => customPicker.click();
    customPicker.oninput = () => {
      bgDot.setCssStyles({ backgroundColor: customPicker.value });
      this.stageEl.setCssStyles({ backgroundColor: customPicker.value });
    };
    customPicker.onchange = () => {
      this.commitChange(() => {
        this.doc.backgroundColor = customPicker.value;
      });
      this.renderViewPopover();
    };

    // Outline Sidebar Color control (matches Pure Tasks Navigation Bar color)
    const outlineBgRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    outlineBgRow.createSpan({ cls: "pn-pop-label", text: "Outline Color" });
    const outlineBgControls = outlineBgRow.createDiv({ cls: "pn-color-row-ctrl" });
    if (this.plugin.settings.outlineColor) {
      const outlineReset = outlineBgControls.createEl("button", {
        cls: "pn-link-btn",
        text: "Reset",
        attr: { type: "button", title: "Reset Outline sidebar to theme default" }
      });
      outlineReset.onclick = () => {
        void (async () => {
          this.plugin.settings.outlineColor = undefined;
          await this.plugin.saveSettings();
          this.renderAll();
        })();
      };
    }
    const outlineDot = outlineBgControls.createEl("button", {
      cls: "pn-color-dot-btn",
      attr: { type: "button", title: "Pick Outline sidebar color" }
    });
    const defaultOutlineHex = document.body.classList.contains("theme-dark")
      ? "#1e1e1e"
      : "#f5f5f5";
    outlineDot.setCssStyles({
      backgroundColor: this.plugin.settings.outlineColor || defaultOutlineHex
    });
    const outlinePicker = outlineBgControls.createEl("input", {
      type: "color",
      cls: "pn-hidden-color-input"
    });
    const outlineSeed = this.plugin.settings.outlineColor || defaultOutlineHex;
    outlinePicker.value = /^#[0-9a-f]{6}$/i.test(outlineSeed) ? outlineSeed : "#f5f5f5";
    outlineDot.onclick = () => outlinePicker.click();
    outlinePicker.oninput = () => {
      outlineDot.setCssStyles({ backgroundColor: outlinePicker.value });
      this.outlineEl.style.setProperty("--pn-surface-sidebar", outlinePicker.value);
      const isDarkOutline = this.getAutoContrastTextColor(outlinePicker.value) === "#ffffff";
      this.outlineEl.toggleClass("is-outline-dark", isDarkOutline);
      this.outlineEl.toggleClass("is-outline-light", !isDarkOutline);
    };
    outlinePicker.onchange = () => {
      void (async () => {
        this.plugin.settings.outlineColor = outlinePicker.value;
        await this.plugin.saveSettings();
        this.renderAll();
      })();
    };

    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const addToggleRow = (label: string, title: string, checked: boolean, onToggle: () => void) => {
      const row = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
      row.createSpan({ cls: "pn-pop-label", text: label, attr: { title } });
      const sw = row.createEl("button", {
        cls: `pn-pop-switch ${checked ? "is-on" : ""}`,
        attr: { type: "button", role: "switch", "aria-checked": String(checked), title }
      });
      sw.onclick = onToggle;
    };

    addToggleRow("Focus Mode", "Dim unrelated branches (F)", this.focusMode, () => {
      this.focusMode = !this.focusMode;
      this.renderAll();
    });

    addToggleRow("Zen Mode", "Hide UI chrome (Z)", this.zenMode, () => {
      this.zenMode = !this.zenMode;
      this.viewPopoverOpen = false;
      this.renderAll();
    });

    addToggleRow("Background Dots", "Show subtle canvas dot grid", this.plugin.settings.showBackgroundDots, () => {
      void (async () => {
        this.plugin.settings.showBackgroundDots = !this.plugin.settings.showBackgroundDots;
        await this.plugin.saveSettings();
        this.stageEl.toggleClass("pn-no-dots", !this.plugin.settings.showBackgroundDots);
        this.renderViewPopover();
      })();
    });

    addToggleRow("Branch Counts", "Show hidden child count badges on collapsed nodes", this.plugin.settings.showBranchCounts !== false, () => {
      void (async () => {
        this.plugin.settings.showBranchCounts = this.plugin.settings.showBranchCounts === false;
        await this.plugin.saveSettings();
        this.renderAll();
      })();
    });

    addToggleRow("Outline Lines", "Show vertical indentation lines in the Outline sidebar", Boolean(this.plugin.settings.showOutlineGuides), () => {
      void (async () => {
        this.plugin.settings.showOutlineGuides = !this.plugin.settings.showOutlineGuides;
        await this.plugin.saveSettings();
        this.outlineEl.toggleClass("pn-hide-guides", !this.plugin.settings.showOutlineGuides);
        this.renderViewPopover();
      })();
    });

    addToggleRow("Hide Completed Tasks", "Hide checked tasks and branches where all tasks are complete", Boolean(this.plugin.settings.hideCompletedTasks), () => {
      void (async () => {
        this.plugin.settings.hideCompletedTasks = !this.plugin.settings.hideCompletedTasks;
        await this.plugin.saveSettings();
        this.renderAll();
      })();
    });

    addToggleRow("Raised Shadow", "Toggle soft elevated 3D shadows vs. flat vector shapes", !this.doc.flatStyle, () => {
      this.commitChange(() => {
        this.doc.flatStyle = !this.doc.flatStyle || undefined;
      });
    });

    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const actionRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-action-row" });

    const allSelected = this.boxes.length > 0 && this.selectedNodeIds.size === this.boxes.length;
    const selectAllBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${allSelected ? "is-active" : ""}`,
      attr: { type: "button", title: "Select all nodes (Cmd/Ctrl+A)" }
    });
    const selIco = selectAllBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(selIco, "check-square");
    selectAllBtn.createSpan({ text: allSelected ? "Clear" : "Select All" });
    selectAllBtn.onclick = () => {
      if (allSelected) {
        this.selectOnly(null);
        this.renderAll();
      } else {
        this.selectAllNodes();
      }
    };

    const undoBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { type: "button", title: "Undo (Cmd/Ctrl+Z)" }
    });
    const undoIco = undoBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(undoIco, "undo-2");
    undoBtn.createSpan({ text: "Undo" });
    undoBtn.disabled = !this.history.canUndo();
    undoBtn.onclick = () => this.undo();

    const redoBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { type: "button", title: "Redo (Cmd/Ctrl+Shift+Z)" }
    });
    const redoIco = redoBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(redoIco, "redo-2");
    redoBtn.createSpan({ text: "Redo" });
    redoBtn.disabled = !this.history.canRedo();
    redoBtn.onclick = () => this.redo();

    const reorgBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { type: "button", title: "Reset all manual drag offsets" }
    });
    const reorgIco = reorgBtn.createSpan({ cls: "pn-pop-act-ico" });
    setIcon(reorgIco, "layout-grid");
    reorgBtn.createSpan({ text: "Tidy" });
    reorgBtn.onclick = () => {
      this.viewPopoverOpen = false;
      this.reorganizeAll();
    };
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
    if (!isMobile || !box || this.editingNodeId || this.zenMode) {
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

    const appendEdgeLabel = (label: string, lx: number, ly: number, color: string, dimmed: boolean) => {
      const lblEl = this.htmlLayerEl.createDiv({
        cls: `pn-edge-label ${dimmed ? "is-dimmed" : ""}`,
        text: label
      });
      lblEl.setCssProps({
        left: `${lx}px`,
        top: `${ly}px`,
        "--pn-edge-label-color": color
      });
    };

    // 1. Render branches from parent to child
    if (this.doc.layout === "brace") {
      // Group visible children by parent to draw crisp curly braces `{`
      const childrenByParent = new Map<string, LayoutNodeBox[]>();
      for (const box of this.boxes) {
        if (!box.parentId) continue;
        let list = childrenByParent.get(box.parentId);
        if (!list) {
          list = [];
          childrenByParent.set(box.parentId, list);
        }
        list.push(box);
      }

      for (const [parentId, kids] of childrenByParent.entries()) {
        const parentBox = this.boxMap.get(parentId);
        if (!parentBox || kids.length === 0) continue;
        const parentShape = this.resolveShape(parentBox);
        const pRightX = parentBox.x + horizAnchorHalfW(parentShape, parentBox.width);
        const childLeftX = Math.min(
          ...kids.map((k) => k.x - horizAnchorHalfW(this.resolveShape(k), k.width))
        );
        const childYs = kids.map((k) => k.y);
        const braceD = buildBraceGroupPath(pRightX, parentBox.y, childLeftX, childYs);
        if (!braceD) continue;

        const isDimmed =
          focusedIds !== null &&
          (!focusedIds.has(parentBox.node.id) || kids.every((k) => !focusedIds.has(k.node.id)));
        const strokeColor =
          parentBox.depth === 0 ? theme.connectionColor : parentBox.color;
        const pathEl = document.createElementNS(SVG_NS, "path");
        pathEl.setAttribute("d", braceD);
        pathEl.setAttribute("fill", "none");
        pathEl.setAttribute("stroke", strokeColor);
        pathEl.setAttribute("stroke-width", parentBox.depth === 0 ? "2.4" : "2");
        pathEl.setAttribute("stroke-linecap", "round");
        pathEl.setAttribute("stroke-linejoin", "round");
        if (this.doc.defaultLineStyle === "dashed") {
          pathEl.setAttribute("stroke-dasharray", "6 5");
        }
        if (isDimmed) pathEl.setAttribute("opacity", "0.16");
        branchesGroup.appendChild(pathEl);

        for (const k of kids) {
          if (k.node.edgeLabel) {
            appendEdgeLabel(
              k.node.edgeLabel,
              (pRightX + childLeftX) / 2,
              k.y - 10,
              k.color,
              isDimmed
            );
          }
        }
      }
    } else if (this.doc.layout === "fishbone") {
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
          branchesGroup.appendChild(subEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(
              box.node.edgeLabel,
              (subRightX + ribXAtY) / 2,
              box.y - 10,
              box.color,
              isDimmed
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
          branchesGroup.appendChild(pathEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(box.node.edgeLabel, ortho.labelX, ortho.labelY, box.color, isDimmed);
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
          branchesGroup.appendChild(pathEl);

          if (box.node.edgeLabel) {
            appendEdgeLabel(box.node.edgeLabel, ortho.labelX, ortho.labelY, box.color, isDimmed);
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
            branchesGroup.appendChild(pathEl);
            if (box.node.edgeLabel) {
              appendEdgeLabel(box.node.edgeLabel, ortho.labelX, ortho.labelY, box.color, isDimmed);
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
            branchesGroup.appendChild(pathEl);
            if (box.node.edgeLabel) {
              appendEdgeLabel(box.node.edgeLabel, stemX + 4, box.y - 10, box.color, isDimmed);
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
          if (parentShape === "line") y1 = parentBox.y + parentBox.height / 2 - 1;
          if (childShape === "line") y2 = box.y + box.height / 2 - 1;
        }

        const branch = buildBranchPath(x1, y1, x2, y2, lineStyle, box.depth, branchVertical);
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
        branchesGroup.appendChild(pathEl);

        if (box.node.edgeLabel) {
          appendEdgeLabel(box.node.edgeLabel, (x1 + x2) / 2, (y1 + y2) / 2, box.color, isDimmed);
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
      const autoTextColor =
        shape !== "line" && fillMode === "solid"
          ? this.getAutoContrastTextColor(fill)
          : theme.nodeText;
      const textColor = box.node.style.textColor || autoTextColor;

      // SVG Shape
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("transform", `translate(${box.x}, ${box.y})`);
      g.setAttribute("data-node-id", box.node.id);
      if (isDimmed) g.setAttribute("opacity", "0.2");

      const shapeD = buildNodeShapePath(shape, box.width, box.height);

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

        const gapRing = document.createElementNS(SVG_NS, "path");
        gapRing.setAttribute("d", shapeD);
        gapRing.setAttribute("fill", "none");
        gapRing.setAttribute("stroke", canvasBg);
        gapRing.setAttribute("stroke-width", "7");
        gapRing.setAttribute("stroke-linejoin", "round");
        g.appendChild(gapRing);
      }

      const shapePath = document.createElementNS(SVG_NS, "path");
      shapePath.setAttribute("d", shapeD);
      shapePath.setAttribute("fill", fill);
      shapePath.setAttribute("stroke", stroke);
      shapePath.setAttribute(
        "stroke-width",
        hideBorder && !isSelected
          ? "0"
          : isSelected
            ? "3"
            : shape === "line"
              ? "2.4"
              : isRoot
                ? "2.2"
                : "1.8"
      );
      shapePath.setAttribute("class", `pn-node-shape ${isSelected ? "is-selected" : ""}`);
      g.appendChild(shapePath);
      shapesGroup.appendChild(g);

      // HTML Node Overlay
      const isFilledNode =
        shape !== "line" && fillMode === "solid" && !this.isNearWhiteHex(fill);
      const isDarkFill =
        shape !== "line" &&
        fillMode === "solid" &&
        this.getAutoContrastTextColor(fill) === "#ffffff";
      const nodeEl = this.htmlLayerEl.createDiv({
        cls: `pn-node ${isRoot ? "is-root" : ""} ${isSelected ? "is-selected" : ""} ${
          isDimmed ? "is-dimmed" : ""
        } ${shape === "star" ? "is-shape-star" : ""} ${isFilledNode ? "is-filled" : ""} ${
          isDarkFill ? "is-dark-fill" : ""
        }`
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

      const contentRow = nodeEl.createDiv({ cls: "pn-node-row" });

      // Task checkbox if node is a Markdown task (- [ ] / - [x])
      if (box.node.isTask) {
        const cb = contentRow.createEl("input", {
          type: "checkbox",
          cls: "pn-task-checkbox"
        });
        cb.checked = !!box.node.taskChecked;
        cb.onpointerdown = (e) => e.stopPropagation();
        cb.onchange = (e) => {
          e.stopPropagation();
          this.commitChange(() => {
            box.node.taskChecked = cb.checked;
          });
        };
      }

      if (this.editingNodeId === box.node.id) {
        const input = contentRow.createEl("textarea", {
          cls: "pn-node-editor",
          attr: { rows: "1" }
        });
        input.value = box.node.text;
        input.setCssStyles({ color: textColor, caretColor: textColor });
        const autoSize = () => {
          input.setCssStyles({ height: "auto" });
          input.setCssStyles({ height: `${Math.max(18, input.scrollHeight)}px` });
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

      // Visual tags pills
      if (box.node.visualTags && box.node.visualTags.length > 0) {
        const tagsRow = nodeEl.createDiv({ cls: "pn-tags-row" });
        for (const tag of box.node.visualTags) {
          const pill = tagsRow.createSpan({ cls: "pn-tag-pill", text: tag });
          pill.style.borderColor = box.color;
        }
      }

      // Fold/Unfold button on nodes with children
      const hasChildren = box.hiddenCount > 0 || parentIdsWithBoxes.has(box.node.id);
      if (hasChildren) {
        const isFoldedNow = box.hiddenCount > 0;
        const foldBtn = nodeEl.createEl("button", {
          cls: `pn-fold-btn ${box.side === "left" ? "is-left" : "is-right"} ${
            isFoldedNow ? "is-collapsed" : ""
          }`,
          text: isFoldedNow ? `${box.hiddenCount}` : "−",
          attr: { title: isFoldedNow ? "Expand Branch" : "Collapse Branch" }
        });
        foldBtn.style.borderColor = box.color;
        foldBtn.onpointerdown = (e) => e.stopPropagation();
        foldBtn.onclick = (e) => {
          e.stopPropagation();
          this.toggleBranchFold(box);
        };
      }

      // Quick '+' add-child handle(s) on hover (click or drag off to create a child)
      const isRootSplit = isRoot && this.doc.layout === "mindmap";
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
          text: "+",
          attr: { title: "Click or drag to add child node" }
        });
        btn.style.borderColor = box.color;
        btn.style.color = box.color;
        btn.onpointerdown = (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          if (this.editingNodeId) {
            const activeInput = this.htmlLayerEl.querySelector("textarea.pn-node-editor");
            if (activeInput instanceof HTMLTextAreaElement) {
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
          this.stageEl.setPointerCapture(e.pointerId);
        };
      };

      if (isRootSplit) {
        mountAddHandle("is-left", "left", false);
        mountAddHandle("is-right", "right", hasChildren);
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
          cls: "pn-resize-handle",
          attr: { title: "Drag to resize node (double-click to reset)" }
        });
        resizeHandle.onpointerdown = (e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          e.preventDefault();
          if (this.editingNodeId) {
            const activeInput = this.htmlLayerEl.querySelector("textarea.pn-node-editor");
            if (activeInput instanceof HTMLTextAreaElement) {
              this.finishEditing(this.editingNodeId, activeInput.value, true);
            }
          }
          this.dragState = {
            mode: "resize",
            nodeId: box.node.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startW: box.width,
            startH: box.height,
            keepSquare: shape === "circle" || shape === "star",
            moved: false
          };
          this.stageEl.setPointerCapture(e.pointerId);
        };
        resizeHandle.ondblclick = (e) => {
          e.stopPropagation();
          this.commitChange(() => {
            box.node.style.customWidth = undefined;
            box.node.style.customHeight = undefined;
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

  private resolveShape(box: LayoutNodeBox): NodeShape {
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
    const header = this.outlineEl.createDiv({ cls: "pn-panel-header" });
    header.createSpan({ text: "Outline" });

    const list = this.outlineEl.createDiv({ cls: "pn-outline-list" });
    let draggedOutlineId: string | null = null;

    const clearDropIndicators = () => {
      list.querySelectorAll(".pn-drop-before, .pn-drop-after, .pn-drop-inside").forEach((el) => {
        el.removeClass("pn-drop-before");
        el.removeClass("pn-drop-after");
        el.removeClass("pn-drop-inside");
      });
    };

    const hideCompleted = Boolean(this.plugin.settings.hideCompletedTasks);
    const outlineHiddenCache = new Map<string, boolean>();
    const outlineVisibleChildrenCache = new Map<string, MindNode[]>();
    const isOutlineHidden = (n: MindNode, isRoot: boolean): boolean => {
      if (!hideCompleted || isRoot) return false;
      const cached = outlineHiddenCache.get(n.id);
      if (cached !== undefined) return cached;
      let hidden = false;
      if (n.isTask) {
        hidden = Boolean(n.taskChecked);
      } else if (n.children.length > 0) {
        hidden = n.children.every((child) => isOutlineHidden(child, false));
      }
      outlineHiddenCache.set(n.id, hidden);
      return hidden;
    };
    const getOutlineVisibleChildren = (n: MindNode): MindNode[] => {
      if (!hideCompleted) return n.children;
      let kids = outlineVisibleChildrenCache.get(n.id);
      if (!kids) {
        kids = n.children.filter((child) => !isOutlineHidden(child, false));
        outlineVisibleChildrenCache.set(n.id, kids);
      }
      return kids;
    };

    const renderItem = (
      container: HTMLElement,
      node: MindNode,
      depth: number,
      parent: MindNode | null
    ) => {
      if (isOutlineHidden(node, depth === 0)) {
        return;
      }
      const branch = container.createDiv({ cls: "pn-outline-branch" });
      const visibleChildren = getOutlineVisibleChildren(node);
      const hasChildren = visibleChildren.length > 0;

      const row = branch.createDiv({
        cls: `pn-outline-item ${this.selectedNodeIds.has(node.id) ? "is-selected" : ""} ${
          hasChildren ? "has-children" : ""
        }`
      });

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

      if (hasChildren) {
        const chev = row.createSpan({
          cls: `pn-outline-chev ${node.collapsed ? "is-collapsed" : ""}`
        });
        setIcon(chev, "chevron-right");
        chev.onclick = (e) => {
          e.stopPropagation();
          this.commitChange(() => {
            node.collapsed = !node.collapsed;
          });
        };
      }

      if (node.isTask) {
        const cb = row.createEl("input", { type: "checkbox", cls: "pn-outline-cb" });
        cb.checked = !!node.taskChecked;
        cb.onclick = (e) => e.stopPropagation();
        cb.onchange = () => {
          this.commitChange(() => {
            node.taskChecked = cb.checked;
          });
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
            this.commitChange(() => {
              node.text = trimmed;
            });
            if (isPrimaryRoot) {
              void this.renameFileForRoot(trimmed);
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
        row.onclick = () => {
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
          attr: { type: "button", title: "Move Up" }
        });
        upBtn.disabled = visibleIdx <= 0;
        bindOutlineAction(upBtn, "up");

        const downBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "↓",
          attr: { type: "button", title: "Move Down" }
        });
        downBtn.disabled = visibleIdx < 0 || visibleIdx >= visibleSiblings.length - 1;
        bindOutlineAction(downBtn, "down");

        const outdentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "←",
          attr: { type: "button", title: "Outdent (Promote)" }
        });
        outdentBtn.disabled = depth <= 1;
        bindOutlineAction(outdentBtn, "outdent");

        const indentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "→",
          attr: { type: "button", title: "Indent (Make Child of Above)" }
        });
        indentBtn.disabled = visibleIdx <= 0;
        bindOutlineAction(indentBtn, "indent");
      }

      if (hasChildren && !node.collapsed) {
        const childrenEl = branch.createDiv({ cls: "pn-outline-children" });
        node.children.forEach((child) => {
          renderItem(childrenEl, child, depth + 1, node);
        });
      }
    };

    this.doc.roots.forEach((root) => {
      renderItem(list, root, 0, null);
    });
  }

  private moveNodeInOutline(nodeId: string, dir: "up" | "down" | "indent" | "outdent"): void {
    const found = this.findNodeAndParent(nodeId);
    if (!found || !found.parent) return;
    const parent = found.parent;
    const idx = parent.children.findIndex((c) => c.id === nodeId);
    if (idx < 0) return;

    this.editingOutlineNodeId = null;
    const hideCompleted = Boolean(this.plugin.settings.hideCompletedTasks);
    const isVisibleSibling = (c: MindNode) =>
      !hideCompleted || !isNodeHiddenByCompletedFilter(c, false);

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

    // 1. Compact Visual Node Shape Picker (5x2 SVG icon tray)
    const shapeSection = body.createDiv({ cls: "pn-insp-section" });
    shapeSection.createDiv({ cls: "pn-pop-section-title", text: "Shape" });
    const shapeGrid = shapeSection.createDiv({ cls: "pn-shape-grid" });
    const activeShape = !isMulti && primaryBox ? this.resolveShape(primaryBox) : null;

    for (const s of NODE_SHAPES) {
      const btn = shapeGrid.createEl("button", {
        cls: `pn-shape-btn ${activeShape === s.id ? "is-active" : ""}`,
        attr: { type: "button", title: s.label, "aria-label": s.label }
      });
      appendShapePreviewSvg(btn, s.id);
      btn.onclick = () => {
        this.commitChange(() => {
          for (const n of targets) {
            n.style.shape = s.id;
          }
        });
      };
    }

    // 2. Clean single-row Branch Color, Fill Color & Text Color pickers
    const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const primaryIsRoot = primaryBox?.depth === 0;
    const addColorRow = (
      label: string,
      currentColor: string | undefined,
      displayFallback: string,
      pickerInitial: string,
      onChange: (c: string | undefined) => void
    ) => {
      const row = body.createDiv({ cls: "pn-pop-row" });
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
      const dot = ctrls.createEl("button", {
        cls: `pn-color-dot-btn ${currentColor ? "" : "is-auto"}`,
        attr: { type: "button", title: `Change ${label}` }
      });
      dot.setCssStyles({ backgroundColor: currentColor || displayFallback });
      const picker = ctrls.createEl("input", {
        type: "color",
        cls: "pn-hidden-color-input"
      });
      const seed = currentColor || pickerInitial;
      picker.value = /^#[0-9a-f]{6}$/i.test(seed) ? seed : "#246fe0";
      dot.onclick = () => picker.click();
      picker.onchange = () => onChange(picker.value);
    };

    const fallbackBranch = primaryBox?.color || "#246fe0";
    addColorRow(
      "Branch Color",
      !isMulti ? primaryNode.style.branchColor : undefined,
      fallbackBranch,
      fallbackBranch,
      (c) => {
        this.commitChange(() => {
          for (const n of targets) n.style.branchColor = c;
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
            n.style.fillMode = val;
            if (val === "none") {
              n.style.fillColor = undefined;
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
    const fillDot = fillCtrls.createEl("button", {
      cls: `pn-color-dot-btn ${activeFillMode === "none" ? "is-auto" : ""}`,
      attr: { type: "button", title: "Pick custom fill color" }
    });
    fillDot.setCssStyles({ backgroundColor: effectiveFillDotColor });
    const fillPicker = fillCtrls.createEl("input", {
      type: "color",
      cls: "pn-hidden-color-input"
    });
    const fillSeed =
      (!isMulti && primaryNode.style.fillColor) ||
      (primaryIsRoot ? activeTheme.rootFill : fallbackBranch);
    fillPicker.value = /^#[0-9a-f]{6}$/i.test(fillSeed) ? fillSeed : "#246fe0";
    fillDot.onclick = () => fillPicker.click();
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

    const effectiveTextDisplay =
      !isMulti && activeFillMode === "solid"
        ? this.getAutoContrastTextColor(
            primaryNode.style.fillColor || (primaryIsRoot ? activeTheme.rootFill : fallbackBranch)
          )
        : activeTheme.nodeText;
    addColorRow(
      "Text Color",
      !isMulti ? primaryNode.style.textColor : undefined,
      effectiveTextDisplay,
      effectiveTextDisplay,
      (c) => {
        this.commitChange(() => {
          for (const n of targets) n.style.textColor = c;
        });
      }
    );

    // 3. Branch Line Style (clean inline segmented control matching Depth)
    const lineRow = body.createDiv({ cls: "pn-pop-row" });
    lineRow.createSpan({ cls: "pn-pop-label", text: "Branch Line" });
    const seg = lineRow.createDiv({ cls: "pn-depth-seg" });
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
            n.style.lineStyle = val;
          }
        });
      };
    }

    // 4. Node Appearance Toggles: Border, Halo Ring, Task Checkbox
    const addNodeSwitchRow = (
      label: string,
      title: string,
      checked: boolean,
      onToggle: () => void
    ) => {
      const row = body.createDiv({ cls: "pn-pop-row" });
      row.createSpan({ cls: "pn-pop-label", text: label, attr: { title } });
      const sw = row.createEl("button", {
        cls: `pn-pop-switch ${checked ? "is-on" : ""}`,
        attr: { type: "button", role: "switch", "aria-checked": String(checked), title }
      });
      sw.onclick = onToggle;
    };

    const showBorder = !targets.every((n) => n.style.hideBorder);
    addNodeSwitchRow("Border", "Show or hide the outline border on filled shapes", showBorder, () => {
      this.commitChange(() => {
        const nextHide = showBorder;
        for (const n of targets) {
          n.style.hideBorder = nextHide || undefined;
        }
      });
    });

    const hasHalo = targets.every((n) => n.style.halo);
    addNodeSwitchRow("Halo Ring", "Highlight key nodes with a soft concentric outer ring", hasHalo, () => {
      this.commitChange(() => {
        const nextHalo = !hasHalo;
        for (const n of targets) {
          n.style.halo = nextHalo || undefined;
        }
      });
    });

    const allTasks = targets.every((n) => n.isTask);
    addNodeSwitchRow("Task Checkbox", "Convert node to a checkable Markdown task", allTasks, () => {
      this.commitChange(() => {
        const nextVal = !allTasks;
        for (const n of targets) {
          n.isTask = nextVal || undefined;
          if (!nextVal) n.taskChecked = undefined;
        }
      });
    });

    // Single-node details (Branch Label, Visual Tags, Node Note, Connections)
    if (!isMulti) {
      const found = this.findNodeAndParent(primaryNode.id);
      const parent = found?.parent ?? null;

      // 5b. Branch / Edge Label (great for Flowchart Yes/No branches)
      if (parent) {
        const edgeSection = body.createDiv({ cls: "pn-insp-section" });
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

      // 6. Visual Tags
      const tagSection = body.createDiv({ cls: "pn-insp-section" });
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

      // 7. Node Note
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

      // 8. Cross-connections on this node
      const nodeConns = this.doc.connections.filter(
        (c) => c.fromKey === primaryNode.metaKey || c.toKey === primaryNode.metaKey
      );
      if (nodeConns.length > 0) {
        const connSection = body.createDiv({ cls: "pn-insp-section" });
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

      // 9. Position & Structure Actions
      const actionsSection = body.createDiv({ cls: "pn-insp-section pn-insp-actions" });

      if (primaryNode.manualOffset) {
        const resetPos = actionsSection.createEl("button", {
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
        const resetSize = actionsSection.createEl("button", {
          cls: "pn-small-btn",
          text: "Reset Node Size"
        });
        resetSize.onclick = () => {
          this.commitChange(() => {
            primaryNode.style.customWidth = undefined;
            primaryNode.style.customHeight = undefined;
          });
        };
      }

      if (parent) {
        const detachBtn = actionsSection.createEl("button", {
          cls: "pn-small-btn",
          text: "Detach as Floating Root"
        });
        detachBtn.onclick = () => this.detachNodeAsRoot(primaryNode.id);
      }

      if (parent || this.doc.roots.length > 1) {
        const delBtn = actionsSection.createEl("button", {
          cls: "pn-small-btn is-danger",
          text: "Delete Node"
        });
        delBtn.onclick = () => this.deleteSelectedNodes();
      }
    } else {
      const actionsSection = body.createDiv({ cls: "pn-insp-section pn-insp-actions" });
      const resetAllPos = actionsSection.createEl("button", {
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

  // ==================== AI INTEGRATION ====================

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
        const toMindNode = (draft: AiNodeDraft, parentOrigin: "heading" | "list", parentLevel?: number): MindNode => {
          const isHeading = parentOrigin === "heading" && (parentLevel ?? 1) < 2;
          return {
            id: createNodeId(),
            metaKey: "",
            text: draft.text,
            note: draft.note,
            origin: isHeading ? "heading" : "list",
            headingLevel: isHeading ? 2 : undefined,
            isTask: draft.isTask || undefined,
            taskChecked: draft.isTask ? false : undefined,
            style: {},
            children: (draft.children ?? []).map((c) => toMindNode(c, "list"))
          };
        };

        this.commitChange(() => {
          if (result.note) {
            found.node.note = found.node.note
              ? `${found.node.note}\n\n${result.note}`
              : result.note;
          }
          if (result.nodes.length > 0) {
            found.node.collapsed = false;
            for (const draft of result.nodes) {
              found.node.children.push(
                toMindNode(draft, found.node.origin, found.node.headingLevel)
              );
            }
          }
        });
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
    this.stageEl.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType !== "touch") return;
        if (
          (e.target as HTMLElement | null)?.closest(
            ".pn-hud, .pn-touch-bar, .pn-zen-exit-btn, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
          )
        ) {
          return;
        }
        this.activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
        this.activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
    this.stageEl.addEventListener("pointerup", endTouchPointer, true);
    this.stageEl.addEventListener("pointercancel", endTouchPointer, true);

    this.stageEl.oncontextmenu = (e) => {
      if (
        (e.target as HTMLElement | null)?.closest(
          ".pn-hud, .pn-touch-bar, .pn-zen-exit-btn, .pn-node, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
        )
      )
        return;
      e.preventDefault();
      if (Date.now() - this.lastMenuOpenTime < 650) return;
      this.openCanvasContextMenu(e);
    };

    this.stageEl.ondblclick = (e) => {
      if (
        (e.target as HTMLElement | null)?.closest(
          ".pn-hud, .pn-touch-bar, .pn-zen-exit-btn, .pn-node, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
        )
      )
        return;
      const rect = this.stageEl.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - this.panX) / this.zoom;
      const worldY = (e.clientY - rect.top - this.panY) / this.zoom;
      this.addNewRootAt(worldX, worldY);
    };

    this.stageEl.onpointerdown = (e) => {
      if (this.pinchState || this.activeTouchPointers.size >= 2) return;
      if (e.button !== 0 && e.button !== 1) return;
      if (
        (e.target as HTMLElement | null)?.closest(
          ".pn-hud, .pn-touch-bar, .pn-shortcut-bar, .pn-zen-exit-btn, .pn-floating-actions, .pn-view-popover, .pn-edge-toggle"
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
      this.stageEl.setPointerCapture(e.pointerId);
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
        const mod = e.metaKey || e.ctrlKey;

        if (e.key === "Escape") {
          if (this.viewPopoverOpen) {
            e.preventDefault();
            this.viewPopoverOpen = false;
            this.renderViewPopover();
            this.renderFloatingActions();
          } else if (this.connectSourceId) {
            e.preventDefault();
            this.connectSourceId = null;
            this.renderAll();
          } else if (this.zenMode) {
            e.preventDefault();
            this.zenMode = false;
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
          this.focusMode = !this.focusMode;
          this.renderAll();
          return;
        }
        if (e.key.toLowerCase() === "z" && !mod) {
          e.preventDefault();
          this.zenMode = !this.zenMode;
          this.renderAll();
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
      isTouch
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
    this.stageEl.setPointerCapture(e.pointerId);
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
      Boolean(this.plugin.settings.hideCompletedTasks),
      this.plugin.settings.showBranchCounts !== false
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
      if (this.dragState.isTouch) {
        const now = Date.now();
        if (
          this.lastTouchTap &&
          this.lastTouchTap.nodeId === this.dragState.nodeId &&
          now - this.lastTouchTap.time < 350
        ) {
          this.lastTouchTap = null;
          this.startEditing(this.dragState.nodeId);
        } else {
          this.lastTouchTap = { nodeId: this.dragState.nodeId, time: now };
          this.renderAll();
        }
      } else {
        this.startEditing(this.dragState.nodeId);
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

  private handleResizePointerMove(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "resize") return;
    const dxWorld = (e.clientX - this.dragState.startClientX) / this.zoom;
    const dyWorld = (e.clientY - this.dragState.startClientY) / this.zoom;
    if (!this.dragState.moved && Math.hypot(dxWorld, dyWorld) < 3) return;
    this.dragState.moved = true;

    const found = this.findNodeAndParent(this.dragState.nodeId);
    if (!found) return;

    let nextW = Math.round(Math.max(56, this.dragState.startW + dxWorld * 2));
    let nextH = Math.round(Math.max(30, this.dragState.startH + dyWorld * 2));
    if (this.dragState.keepSquare) {
      const d = Math.max(56, Math.round(this.dragState.startW + Math.max(dxWorld, dyWorld) * 2));
      nextW = d;
      nextH = d;
    }

    found.node.style.customWidth = nextW;
    found.node.style.customHeight = nextH;

    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const layoutRes = computeLayout(
      this.doc,
      theme,
      this.expandedOverrideIds,
      Boolean(this.plugin.settings.hideCompletedTasks),
      this.plugin.settings.showBranchCounts !== false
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
      isRootParent && this.doc.layout === "mindmap" && parentBox
        ? dropWorldX < parentBox.x
          ? "left"
          : "right"
        : side;

    this.addChildToNode(parentId, finalSide, { x: dropWorldX, y: dropWorldY });
  }

  // ==================== CONTEXT MENUS (MAC & IPAD) ====================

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
    menu.addSeparator();

    this.addMenuSubmenu(menu, "Layout", "git-fork", (sub) => {
      const layouts: Array<[LayoutMode, string]> = [
        ["mindmap", "Map (Balanced)"],
        ["right", "Right"],
        ["left", "Left"],
        ["radial", "Radial"],
        ["brace", "Brace"],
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
    });

    menu.addSeparator();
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
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle(this.zenMode ? "Exit Zen Mode" : "Enter Zen Mode")
        .setIcon("maximize")
        .onClick(() => {
          this.zenMode = !this.zenMode;
          this.renderAll();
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
      if (box.node.origin === "heading") {
        const hasNote = Boolean(box.node.note && box.node.note.trim().length > 0);
        menu.addItem((item) =>
          item
            .setTitle(hasNote ? "Edit Note" : "Add Note")
            .setIcon("sticky-note")
            .onClick(() => {
              this.selectOnly(box.node.id);
              this.viewPopoverTab = "node";
              this.viewPopoverOpen = true;
              this.renderViewPopover();
              this.renderFloatingActions();
              window.setTimeout(() => {
                const ta = this.viewPopoverEl.querySelector<HTMLTextAreaElement>("textarea");
                ta?.focus();
              }, 20);
            })
        );
      }
      menu.addSeparator();
    }

    // Condensed Style Submenus (apply to all selected nodes)
    this.addMenuSubmenu(
      menu,
      isMulti ? `Shape (${targets.length} nodes)` : "Shape",
      "shapes",
      (sub) => {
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
      }
    );

    this.addMenuSubmenu(menu, "Branch & Border Color", "palette", (sub) => {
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
    });

    this.addMenuSubmenu(menu, "Branch Line", "git-branch", (sub) => {
      const curLine = !isMulti ? box.node.style.lineStyle ?? this.doc.defaultLineStyle : null;
      const styles: Array<[BranchLineStyle, string]> = [
        ["tapered", "Tapered"],
        ["uniform", "Uniform"],
        ["dashed", "Dashed"]
      ];
      for (const [val, label] of styles) {
        sub.addItem((it) =>
          it
            .setTitle(label)
            .setChecked(curLine === val)
            .onClick(() => {
              this.commitChange(() => {
                for (const n of targets) n.style.lineStyle = val;
              });
            })
        );
      }
    });

    menu.addSeparator();
    const allTasks = targets.every((n) => n.isTask);
    menu.addItem((item) =>
      item
        .setTitle(allTasks ? "Remove Task Checkbox" : "Convert to Task")
        .setIcon("check-square")
        .onClick(() => {
          this.commitChange(() => {
            const nextVal = !allTasks;
            for (const n of targets) {
              n.isTask = nextVal || undefined;
              if (!nextVal) n.taskChecked = undefined;
            }
          });
        })
    );

    if (!isMulti) {
      menu.addItem((item) =>
        item
          .setTitle("Tags, Note & Connections…")
          .setIcon("sliders-horizontal")
          .onClick(() => {
            this.viewPopoverTab = "node";
            this.viewPopoverOpen = true;
            this.renderViewPopover();
            this.renderFloatingActions();
          })
      );
      menu.addItem((item) =>
        item
          .setTitle("Connect to Another Node…")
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
            .setTitle(isFoldedNow ? "Expand Branch" : "Collapse Branch")
            .setIcon(isFoldedNow ? "chevrons-up-down" : "chevrons-down-up")
            .onClick(() => {
              this.toggleBranchFold(box);
            })
        );
      }
      if (!isRoot) {
        menu.addItem((item) =>
          item
            .setTitle("Detach as Floating Root")
            .setIcon("ungroup")
            .onClick(() => this.detachNodeAsRoot(box.node.id))
        );
      }
    }

    const anyMoved = targets.some((n) => n.manualOffset);
    if (anyMoved) {
      menu.addItem((item) =>
        item
          .setTitle(isMulti ? "Reset Selected Positions" : "Reset Position")
          .setIcon("rotate-ccw")
          .onClick(() => {
            this.commitChange(() => {
              for (const n of targets) n.manualOffset = undefined;
            });
          })
      );
    }

    const anyResized = targets.some((n) => n.style.customWidth || n.style.customHeight);
    if (anyResized) {
      menu.addItem((item) =>
        item
          .setTitle(isMulti ? "Reset Selected Sizes" : "Reset Size")
          .setIcon("minimize-2")
          .onClick(() => {
            this.commitChange(() => {
              for (const n of targets) {
                n.style.customWidth = undefined;
                n.style.customHeight = undefined;
              }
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
    let x = worldX;
    let y = worldY;
    if (x === undefined || y === undefined) {
      let maxY = 0;
      let centerX = 0;
      if (this.boxes.length > 0) {
        let minX = Infinity;
        let maxX = -Infinity;
        maxY = -Infinity;
        for (const b of this.boxes) {
          minX = Math.min(minX, b.x - b.width / 2);
          maxX = Math.max(maxX, b.x + b.width / 2);
          maxY = Math.max(maxY, b.y + b.height / 2);
        }
        centerX = (minX + maxX) / 2;
      }
      x = centerX;
      y = this.boxes.length > 0 ? maxY + 120 : 0;
    }

    const newRoot: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Topic",
      origin: "heading",
      headingLevel: 1,
      rootPosition: { x, y },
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

  private inferChildMarkdownFormat(
    parent: MindNode,
    grandParent: MindNode | null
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

    // 1. Match existing children of this parent (last child wins)
    if (parent.children.length > 0) {
      return mirror(parent.children[parent.children.length - 1]);
    }

    // 2. Match cousin pattern at the same outline depth (e.g., sibling ## headings whose children are tasks)
    const peerParents = grandParent ? grandParent.children : this.doc.roots;
    for (const peer of peerParents) {
      if (peer.id !== parent.id && peer.children.length > 0) {
        return mirror(peer.children[peer.children.length - 1]);
      }
    }

    // 3. Inherit parent's own task or ordered list style
    if (parent.isTask) {
      return { origin: "list", isTask: true, taskChecked: false };
    }
    if (parent.origin === "list" && parent.listStyle === "ordered") {
      return { origin: "list", listStyle: "ordered" };
    }

    // 4. Default: level-1 heading spawns level-2 heading; deeper levels spawn list items
    if (parent.origin === "heading" && (parent.headingLevel ?? 1) < 2) {
      return { origin: "heading", headingLevel: 2 };
    }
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
    const inferred = this.inferChildMarkdownFormat(found.node, found.parent);
    const newNode: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Idea",
      ...inferred,
      side: isRootParent && this.doc.layout === "mindmap" ? side : undefined,
      style: {},
      children: []
    };

    this.commitChange(() => {
      if (isRootParent && this.doc.layout === "mindmap" && side) {
        found.node.children.forEach((child, cIdx) => {
          if (!child.side) {
            child.side = cIdx % 2 === 0 ? "right" : "left";
          }
        });
      }
      found.node.collapsed = false;
      found.node.children.push(newNode);
      if (dropWorldPos) {
        const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
        const tempLayout = computeLayout(
          this.doc,
          theme,
          this.expandedOverrideIds,
          Boolean(this.plugin.settings.hideCompletedTasks),
          this.plugin.settings.showBranchCounts !== false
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
      isDirectChildOfRoot && this.doc.layout === "mindmap"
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
      style: {},
      children: []
    };

    this.commitChange(() => {
      if (isDirectChildOfRoot && this.doc.layout === "mindmap") {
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
    const isPrimaryRoot = Boolean(found && this.doc.roots[0]?.id === found.node.id);

    if (fromBlur) {
      if (changed && found) {
        this.commitChange(() => {
          found.node.text = trimmed;
        }, false);
        if (isPrimaryRoot) {
          void this.renameFileForRoot(trimmed);
        }
      }
      const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
      const layoutRes = computeLayout(
        this.doc,
        theme,
        this.expandedOverrideIds,
        Boolean(this.plugin.settings.hideCompletedTasks),
        this.plugin.settings.showBranchCounts !== false
      );
      this.boxes = layoutRes.boxes;
      this.boxMap = layoutRes.boxMap;
      this.renderCanvas(theme);
      this.renderTouchBar();
      if (this.showOutline) {
        this.renderOutline();
      }
      return;
    }

    if (changed && found) {
      this.commitChange(() => {
        found.node.text = trimmed;
      });
      if (isPrimaryRoot) {
        void this.renameFileForRoot(trimmed);
      }
    } else {
      this.renderAll();
    }
    this.stageEl.focus({ preventScroll: true });
  }

  private async renameFileForRoot(newTitle: string): Promise<void> {
    const file = this.file;
    if (!file) return;

    const sanitized = newTitle
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, "$2$1")
      .replace(/[\\/:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+/, "")
      .trim();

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

  private zoomToFit(maxZoom = 2.6): void {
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

    const contentW = Math.max(120, maxX - minX);
    const contentH = Math.max(120, maxY - minY);
    const pad = 64;
    const scaleX = (rect.width - pad * 2) / contentW;
    const scaleY = (rect.height - pad * 2) / contentH;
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

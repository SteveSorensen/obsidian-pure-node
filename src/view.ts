import { Menu, MenuItem, Notice, TextFileView, WorkspaceLeaf, setIcon } from "obsidian";
import type PureNodePlugin from "./main";
import {
  BranchLineStyle,
  LayoutMode,
  LayoutNodeBox,
  MindMapDocument,
  MindNode,
  NodeShape,
  ThemeId
} from "./types";
import {
  assignMetaKeys,
  createNodeId,
  parseMarkdownToDocument,
  serializeDocumentToMarkdown
} from "./parser";
import { computeLayout } from "./layout";
import {
  NODE_SHAPES,
  buildBranchPath,
  buildConnectionPath,
  buildNodeShapePath,
  buildShapePreviewSvg
} from "./shapes";
import { CANVAS_BG_SWATCHES, SWATCH_COLORS, THEMES, getThemeVariant } from "./themes";
import { HistoryStack } from "./history";
import { AiNodeDraft, isDesktopAiAvailable } from "./ai";
import { PureNodeAiModal } from "./aiModal";

export const VIEW_TYPE_PURE_NODE = "pure-node-view";

const SVG_NS = "http://www.w3.org/2000/svg";

export class PureNodeView extends TextFileView {
  private plugin: PureNodePlugin;
  private doc: MindMapDocument;
  private history = new HistoryStack(60);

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
  private viewPopoverTab: "map" | "node" = "map";
  private connectSourceId: string | null = null;

  // Layout cache
  private boxes: LayoutNodeBox[] = [];
  private boxMap = new Map<string, LayoutNodeBox>();

  // DOM refs
  private rootEl!: HTMLDivElement;
  private workspaceEl!: HTMLDivElement;
  private outlineEl!: HTMLDivElement;
  private leftEdgeToggleEl!: HTMLButtonElement;
  private stageEl!: HTMLDivElement;
  private worldEl!: HTMLDivElement;
  private svgEl!: SVGSVGElement;
  private htmlLayerEl!: HTMLDivElement;
  private floatingActionsEl!: HTMLDivElement;
  private viewPopoverEl!: HTMLDivElement;
  private hudEl!: HTMLDivElement;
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
        origDx: number;
        origDy: number;
        origRootPos?: { x: number; y: number };
        moved: boolean;
        dropTargetId: string | null;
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
    return serializeDocumentToMarkdown(this.doc);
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

    // Header action to switch to Markdown view
    this.addAction("file-text", "Switch to Markdown View", () => {
      void (async () => {
        await this.flushSave();
        await this.plugin.switchLeafToMarkdown(this.leaf);
      })();
    });

    this.rootEl = this.contentEl.createDiv({ cls: "pn-root" });
    this.bannerEl = this.rootEl.createDiv({ cls: "pn-connect-banner pn-hidden" });
    this.workspaceEl = this.rootEl.createDiv({ cls: "pn-workspace" });

    this.outlineEl = this.workspaceEl.createDiv({ cls: "pn-outline-panel" });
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

    this.hudEl = this.stageEl.createDiv({ cls: "pn-hud" });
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
    this.renderHud();
    this.renderAll();
  }

  public async onClose(): Promise<void> {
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
    return document.body.classList.contains("theme-dark");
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

  private renderAll(): void {
    if (!this.rootEl) return;
    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    this.stageEl.style.backgroundColor = this.doc.backgroundColor || theme.canvasBg;
    this.stageEl.style.setProperty("--pn-dot-color", theme.canvasDot);
    this.stageEl.toggleClass("pn-no-dots", !this.plugin.settings.showBackgroundDots);
    this.stageEl.toggleClass("is-select-mode", this.selectMode);
    this.rootEl.toggleClass("is-zen", this.zenMode);
    this.rootEl.toggleClass("has-outline-open", this.showOutline);

    this.outlineEl.toggleClass("is-collapsed", !this.showOutline);

    const layoutRes = computeLayout(this.doc, theme);
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;

    this.renderEdgeToggles();
    this.renderFloatingActions();
    this.renderViewPopover();
    this.renderConnectBanner();
    this.renderCanvas(theme);
    this.renderHud();
    this.renderTouchBar();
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
            new Notice("Select a node first to start a connection.");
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
      const hudRect = this.hudEl?.getBoundingClientRect();
      if (topBarRect && topBarRect.bottom > 0) {
        minTop = Math.max(margin, topBarRect.bottom + 10);
      }
      if (hudRect && hudRect.top > minTop + 120) {
        maxBottom = Math.min(maxBottom, hudRect.top - 10);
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
        dom.style.left = `${left}px`;
        dom.style.top = `${top}px`;
      }
      if (rect.height > availH) {
        dom.style.maxHeight = `${availH}px`;
        dom.style.overflowY = "auto";
      }
    });
  }

  private renderViewPopover(): void {
    if (!this.viewPopoverOpen || this.zenMode) {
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
      this.viewPopoverTab = "node";
      this.renderViewPopover();
    };

    if (this.viewPopoverTab === "node") {
      this.renderNodeSettingsInto(this.viewPopoverEl);
      return;
    }

    this.viewPopoverEl.createDiv({ cls: "pn-pop-section-title", text: "Layout" });
    const layoutGrid = this.viewPopoverEl.createDiv({ cls: "pn-layout-grid" });
    const layoutOptions: Array<[LayoutMode, string, string]> = [
      ["mindmap", "Mind Map", "git-fork"],
      ["right", "Right", "arrow-right-from-line"],
      ["left", "Left", "arrow-left-from-line"],
      ["vertical", "Vertical", "network"],
      ["radial", "Radial", "orbit"]
    ];
    for (const [val, label, icon] of layoutOptions) {
      const tile = layoutGrid.createEl("button", {
        cls: `pn-layout-tile ${this.doc.layout === val ? "is-active" : ""}`
      });
      setIcon(tile, icon);
      tile.createSpan({ text: label });
      tile.onclick = () => {
        this.commitChange(() => {
          this.doc.layout = val;
        });
        this.zoomToFit();
      };
    }

    const themeRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
    themeRow.createSpan({ cls: "pn-pop-label", text: "Theme" });
    const themeSelect = themeRow.createEl("select", { cls: "pn-pop-select" });
    for (const t of Object.values(THEMES)) {
      const opt = themeSelect.createEl("option", { value: t.id, text: t.name });
      if (this.doc.theme === t.id) opt.selected = true;
    }
    themeSelect.onchange = () => {
      this.commitChange(() => {
        this.doc.theme = themeSelect.value as ThemeId;
      });
    };

    // Canvas Background swatches + custom color picker
    const bgSection = this.viewPopoverEl.createDiv({ cls: "pn-insp-section" });
    bgSection.createDiv({ cls: "pn-pop-section-title", text: "Canvas Background" });
    const bgRow = bgSection.createDiv({ cls: "pn-swatch-row" });
    const bgReset = bgRow.createEl("button", {
      cls: `pn-swatch pn-swatch-reset ${!this.doc.backgroundColor ? "is-active" : ""}`,
      text: "×",
      attr: { title: "Auto (Theme Default)" }
    });
    bgReset.onclick = () => {
      this.commitChange(() => {
        this.doc.backgroundColor = undefined;
      });
    };
    for (const color of CANVAS_BG_SWATCHES) {
      const sw = bgRow.createEl("button", {
        cls: `pn-swatch ${this.doc.backgroundColor?.toLowerCase() === color ? "is-active" : ""}`,
        attr: { title: color }
      });
      sw.style.backgroundColor = color;
      sw.onclick = () => {
        this.commitChange(() => {
          this.doc.backgroundColor = color;
        });
      };
    }
    const customPicker = bgRow.createEl("input", {
      type: "color",
      cls: "pn-color-picker-swatch",
      attr: { title: "Pick custom canvas background color" }
    });
    const activeTheme = getThemeVariant(this.doc.theme, this.isDarkMode());
    customPicker.value = this.doc.backgroundColor || activeTheme.canvasBg;
    customPicker.oninput = () => {
      this.stageEl.style.backgroundColor = customPicker.value;
    };
    customPicker.onchange = () => {
      this.commitChange(() => {
        this.doc.backgroundColor = customPicker.value;
      });
    };

    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const addToggleRow = (label: string, checked: boolean, onToggle: () => void) => {
      const row = this.viewPopoverEl.createDiv({ cls: "pn-pop-row" });
      row.createSpan({ cls: "pn-pop-label", text: label });
      const sw = row.createEl("button", {
        cls: `pn-pop-switch ${checked ? "is-on" : ""}`,
        attr: { role: "switch", "aria-checked": String(checked) }
      });
      sw.onclick = onToggle;
    };

    addToggleRow("Focus Mode (F)", this.focusMode, () => {
      this.focusMode = !this.focusMode;
      this.renderAll();
    });

    addToggleRow("Zen Mode (Z)", this.zenMode, () => {
      this.zenMode = !this.zenMode;
      this.viewPopoverOpen = false;
      this.renderAll();
    });

    addToggleRow("Background Dots", this.plugin.settings.showBackgroundDots, async () => {
      this.plugin.settings.showBackgroundDots = !this.plugin.settings.showBackgroundDots;
      await this.plugin.saveSettings();
      this.stageEl.toggleClass("pn-no-dots", !this.plugin.settings.showBackgroundDots);
      this.renderViewPopover();
      this.renderHud();
    });

    this.viewPopoverEl.createDiv({ cls: "pn-pop-divider" });

    const actionRow = this.viewPopoverEl.createDiv({ cls: "pn-pop-action-row" });

    const allSelected = this.boxes.length > 0 && this.selectedNodeIds.size === this.boxes.length;
    const selectAllBtn = actionRow.createEl("button", {
      cls: `pn-pop-action-btn ${allSelected ? "is-active" : ""}`,
      attr: { title: "Select all nodes (Cmd/Ctrl+A)" }
    });
    setIcon(selectAllBtn, "check-square");
    selectAllBtn.createSpan({ text: allSelected ? "Clear" : "All" });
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
      attr: { title: "Undo (Cmd/Ctrl+Z)" }
    });
    setIcon(undoBtn, "undo-2");
    undoBtn.createSpan({ text: "Undo" });
    undoBtn.disabled = !this.history.canUndo();
    undoBtn.onclick = () => this.undo();

    const redoBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { title: "Redo (Cmd/Ctrl+Shift+Z)" }
    });
    setIcon(redoBtn, "redo-2");
    redoBtn.createSpan({ text: "Redo" });
    redoBtn.disabled = !this.history.canRedo();
    redoBtn.onclick = () => this.redo();

    const reorgBtn = actionRow.createEl("button", {
      cls: "pn-pop-action-btn",
      attr: { title: "Reset all manual drag offsets" }
    });
    setIcon(reorgBtn, "layout-grid");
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

  private renderHud(): void {
    this.hudEl.empty();

    const selectBtn = this.hudEl.createEl("button", {
      cls: `pn-hud-btn ${this.selectMode ? "is-active" : ""}`,
      attr: { title: "Box Select Mode (or hold Shift + Drag anytime)" }
    });
    setIcon(selectBtn, "box-select");
    selectBtn.onclick = () => {
      this.selectMode = !this.selectMode;
      this.stageEl.toggleClass("is-select-mode", this.selectMode);
      this.renderHud();
    };

    const dotsBtn = this.hudEl.createEl("button", {
      cls: `pn-hud-btn ${this.plugin.settings.showBackgroundDots ? "is-active" : ""}`,
      attr: {
        title: "Toggle Background Alignment Dots",
        "aria-pressed": String(this.plugin.settings.showBackgroundDots)
      }
    });
    setIcon(dotsBtn, "grid");
    dotsBtn.onclick = () => {
      this.plugin.settings.showBackgroundDots = !this.plugin.settings.showBackgroundDots;
      this.stageEl.toggleClass("pn-no-dots", !this.plugin.settings.showBackgroundDots);
      dotsBtn.blur();
      this.renderHud();
      if (this.viewPopoverOpen) {
        this.renderViewPopover();
      }
      void this.plugin.saveSettings();
    };

    const zoomOut = this.hudEl.createEl("button", {
      cls: "pn-hud-btn",
      attr: { title: "Zoom Out" }
    });
    setIcon(zoomOut, "minus");
    zoomOut.onclick = () => this.setZoom(this.zoom * 0.85);

    const zoomPct = this.hudEl.createEl("button", {
      cls: "pn-hud-pct",
      text: `${Math.round(this.zoom * 100)}%`,
      attr: { title: "Zoom to Fit (0)" }
    });
    zoomPct.onclick = () => this.zoomToFit();

    const zoomIn = this.hudEl.createEl("button", {
      cls: "pn-hud-btn",
      attr: { title: "Zoom In" }
    });
    setIcon(zoomIn, "plus");
    zoomIn.onclick = () => this.setZoom(this.zoom * 1.18);

    const centerBtn = this.hudEl.createEl("button", {
      cls: "pn-hud-btn",
      attr: { title: "Center Map" }
    });
    setIcon(centerBtn, "crosshair");
    centerBtn.onclick = () => this.centerView();

    const fitBtn = this.hudEl.createEl("button", {
      cls: "pn-hud-btn",
      attr: { title: "Zoom to Fit" }
    });
    setIcon(fitBtn, "maximize-2");
    fitBtn.onclick = () => this.zoomToFit();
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

  private updateHudZoomText(): void {
    const pct = this.hudEl.querySelector(".pn-hud-pct");
    if (pct) {
      pct.textContent = `${Math.round(this.zoom * 100)}%`;
    }
  }

  private renderCanvas(theme: ReturnType<typeof getThemeVariant>): void {
    this.svgEl.innerHTML = "";
    this.htmlLayerEl.empty();

    const focusedIds = this.getFocusedNodeIds();
    const isVertical = this.doc.layout === "vertical";

    const defs = document.createElementNS(SVG_NS, "defs");
    const marker = document.createElementNS(SVG_NS, "marker");
    marker.setAttribute("id", "pn-arrow");
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "6");
    marker.setAttribute("markerHeight", "6");
    marker.setAttribute("orient", "auto-start-reverse");
    const arrowPath = document.createElementNS(SVG_NS, "path");
    arrowPath.setAttribute("d", "M 0 1.5 L 9 5 L 0 8.5 z");
    arrowPath.setAttribute("fill", theme.connectionColor);
    marker.appendChild(arrowPath);
    defs.appendChild(marker);
    this.svgEl.appendChild(defs);

    const branchesGroup = document.createElementNS(SVG_NS, "g");
    const connectionsGroup = document.createElementNS(SVG_NS, "g");
    const shapesGroup = document.createElementNS(SVG_NS, "g");
    this.svgEl.appendChild(branchesGroup);
    this.svgEl.appendChild(connectionsGroup);
    this.svgEl.appendChild(shapesGroup);

    // 1. Render branches from parent to child
    for (const box of this.boxes) {
      if (!box.parentId) continue;
      const parentBox = this.boxMap.get(box.parentId);
      if (!parentBox) continue;

      const isDimmed =
        focusedIds !== null && (!focusedIds.has(box.node.id) || !focusedIds.has(parentBox.node.id));
      const lineStyle: BranchLineStyle = box.node.style.lineStyle ?? this.doc.defaultLineStyle;

      let x1 = parentBox.x;
      let y1 = parentBox.y;
      let x2 = box.x;
      let y2 = box.y;

      const childShape = this.resolveShape(box);
      const parentShape = this.resolveShape(parentBox);

      if (isVertical) {
        y1 = parentBox.y + parentBox.height / 2;
        y2 = box.y - box.height / 2;
      } else if (this.doc.layout !== "radial") {
        const goesRight = box.x >= parentBox.x;
        x1 = goesRight ? parentBox.x + parentBox.width / 2 : parentBox.x - parentBox.width / 2;
        x2 = goesRight ? box.x - box.width / 2 : box.x + box.width / 2;
        if (parentShape === "line") y1 = parentBox.y + parentBox.height / 2 - 1;
        if (childShape === "line") y2 = box.y + box.height / 2 - 1;
      }

      const branch = buildBranchPath(x1, y1, x2, y2, lineStyle, box.depth, isVertical);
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

      const connPath = buildConnectionPath(fromBox.x, fromBox.y, toBox.x, toBox.y);
      const pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.setAttribute("d", connPath.d);
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke", conn.color || theme.connectionColor);
      pathEl.setAttribute("stroke-width", "2");
      pathEl.setAttribute("stroke-dasharray", "6 4");
      pathEl.setAttribute("marker-end", "url(#pn-arrow)");
      pathEl.setAttribute("class", "pn-connection-path");
      connectionsGroup.appendChild(pathEl);

      if (conn.label) {
        const labelEl = this.htmlLayerEl.createDiv({
          cls: "pn-connection-label",
          text: conn.label
        });
        labelEl.style.left = `${connPath.midX}px`;
        labelEl.style.top = `${connPath.midY}px`;
      }
    }

    // 3. Render node shapes (SVG) and node overlays (HTML)
    for (const box of this.boxes) {
      const isSelected = this.selectedNodeIds.has(box.node.id);
      const isDimmed = focusedIds !== null && !focusedIds.has(box.node.id);
      const shape = this.resolveShape(box);
      const isRoot = box.depth === 0;

      const fill =
        shape === "line"
          ? "none"
          : box.node.style.fillColor || (isRoot ? theme.rootFill : theme.nodeFill);
      const stroke =
        box.node.style.borderColor || (isRoot ? theme.rootBorder : box.color);
      const textColor =
        box.node.style.textColor || (isRoot ? theme.rootText : theme.nodeText);

      // SVG Shape
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("transform", `translate(${box.x}, ${box.y})`);
      g.setAttribute("data-node-id", box.node.id);
      if (isDimmed) g.setAttribute("opacity", "0.2");

      const shapePath = document.createElementNS(SVG_NS, "path");
      shapePath.setAttribute("d", buildNodeShapePath(shape, box.width, box.height));
      shapePath.setAttribute("fill", fill);
      shapePath.setAttribute("stroke", stroke);
      shapePath.setAttribute(
        "stroke-width",
        isSelected ? "3" : shape === "line" ? "2.4" : isRoot ? "2.2" : "1.8"
      );
      shapePath.setAttribute("class", `pn-node-shape ${isSelected ? "is-selected" : ""}`);
      g.appendChild(shapePath);
      shapesGroup.appendChild(g);

      // HTML Node Overlay
      const nodeEl = this.htmlLayerEl.createDiv({
        cls: `pn-node ${isRoot ? "is-root" : ""} ${isSelected ? "is-selected" : ""} ${
          isDimmed ? "is-dimmed" : ""
        }`
      });
      nodeEl.dataset.nodeId = box.node.id;
      nodeEl.style.left = `${box.x - box.width / 2}px`;
      nodeEl.style.top = `${box.y - box.height / 2}px`;
      nodeEl.style.width = `${box.width}px`;
      nodeEl.style.height = `${box.height}px`;
      nodeEl.style.color = textColor;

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
        input.style.color = textColor;
        const autoSize = () => {
          input.style.height = "auto";
          input.style.height = `${Math.max(18, input.scrollHeight)}px`;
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
      const hasChildren = box.node.children.length > 0;
      if (hasChildren) {
        const foldBtn = nodeEl.createEl("button", {
          cls: `pn-fold-btn ${box.side === "left" ? "is-left" : "is-right"} ${
            box.node.collapsed ? "is-collapsed" : ""
          }`,
          text: box.node.collapsed ? `${box.hiddenCount}` : "−",
          attr: { title: box.node.collapsed ? "Expand branch" : "Collapse branch" }
        });
        foldBtn.style.borderColor = box.color;
        foldBtn.onpointerdown = (e) => e.stopPropagation();
        foldBtn.onclick = (e) => {
          e.stopPropagation();
          this.commitChange(() => {
            box.node.collapsed = !box.node.collapsed;
          });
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
            const activeInput = this.htmlLayerEl.querySelector(
              "textarea.pn-node-editor"
            ) as HTMLTextAreaElement | null;
            if (activeInput) {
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
          this.doc.layout === "vertical"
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
            const activeInput = this.htmlLayerEl.querySelector(
              "textarea.pn-node-editor"
            ) as HTMLTextAreaElement | null;
            if (activeInput) {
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

    const renderItem = (
      container: HTMLElement,
      node: MindNode,
      depth: number,
      parent: MindNode | null,
      index: number
    ) => {
      const branch = container.createDiv({ cls: "pn-outline-branch" });
      const hasChildren = node.children.length > 0;

      const row = branch.createDiv({
        cls: `pn-outline-item ${this.selectedNodeIds.has(node.id) ? "is-selected" : ""} ${
          hasChildren ? "has-children" : ""
        }`
      });

      const isEditingThisOutline = this.editingOutlineNodeId === node.id;
      if (parent && !isEditingThisOutline) {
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
            this.commitChange(() => {
              node.text = trimmed;
            });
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
        const label = row.createSpan({
          cls: "pn-outline-label",
          text: node.text.replace(/\*\*/g, "")
        });
        row.onclick = () => {
          const wasSelected = this.selectedNodeId === node.id && this.selectedNodeIds.size === 1;
          this.selectOnly(node.id);
          this.panToNode(node.id);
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
          this.panToNode(node.id);
          this.editingOutlineNodeId = node.id;
          this.renderOutline();
        };
      }

      if (parent) {
        const actions = row.createDiv({ cls: "pn-outline-actions" });

        const upBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "↑",
          attr: { title: "Move Up" }
        });
        upBtn.disabled = index === 0;
        upBtn.onclick = (e) => {
          e.stopPropagation();
          this.moveNodeInOutline(node.id, "up");
        };

        const downBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "↓",
          attr: { title: "Move Down" }
        });
        downBtn.disabled = index === parent.children.length - 1;
        downBtn.onclick = (e) => {
          e.stopPropagation();
          this.moveNodeInOutline(node.id, "down");
        };

        const outdentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "←",
          attr: { title: "Outdent (Promote)" }
        });
        outdentBtn.disabled = depth <= 1;
        outdentBtn.onclick = (e) => {
          e.stopPropagation();
          this.moveNodeInOutline(node.id, "outdent");
        };

        const indentBtn = actions.createEl("button", {
          cls: "pn-outline-act-btn",
          text: "→",
          attr: { title: "Indent (Make Child of Above)" }
        });
        indentBtn.disabled = index === 0;
        indentBtn.onclick = (e) => {
          e.stopPropagation();
          this.moveNodeInOutline(node.id, "indent");
        };
      }

      if (hasChildren && !node.collapsed) {
        const childrenEl = branch.createDiv({ cls: "pn-outline-children" });
        node.children.forEach((child, cIdx) => {
          renderItem(childrenEl, child, depth + 1, node, cIdx);
        });
      }
    };

    this.doc.roots.forEach((root, rIdx) => {
      renderItem(list, root, 0, null, rIdx);
    });
  }

  private moveNodeInOutline(nodeId: string, dir: "up" | "down" | "indent" | "outdent"): void {
    const found = this.findNodeAndParent(nodeId);
    if (!found || !found.parent) return;
    const parent = found.parent;
    const idx = parent.children.findIndex((c) => c.id === nodeId);
    if (idx < 0) return;

    if (dir === "up" && idx > 0) {
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        parent.children.splice(idx - 1, 0, item);
      });
    } else if (dir === "down" && idx < parent.children.length - 1) {
      this.commitChange(() => {
        const [item] = parent.children.splice(idx, 1);
        parent.children.splice(idx + 1, 0, item);
      });
    } else if (dir === "indent" && idx > 0) {
      const prevSibling = parent.children[idx - 1];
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

    // 1. Node Shape Picker
    const shapeSection = body.createDiv({ cls: "pn-insp-section" });
    shapeSection.createDiv({ cls: "pn-insp-label", text: "Node Shape" });
    const shapeGrid = shapeSection.createDiv({ cls: "pn-shape-grid" });
    const activeShape = !isMulti && primaryBox ? this.resolveShape(primaryBox) : null;

    for (const s of NODE_SHAPES) {
      const btn = shapeGrid.createEl("button", {
        cls: `pn-shape-btn ${activeShape === s.id ? "is-active" : ""}`,
        attr: { title: s.label }
      });
      btn.innerHTML = `${buildShapePreviewSvg(s.id)}<span>${s.label}</span>`;
      btn.onclick = () => {
        this.commitChange(() => {
          for (const n of targets) {
            n.style.shape = s.id;
          }
        });
      };
    }

    // 2. Branch / Border Color
    const colorSection = body.createDiv({ cls: "pn-insp-section" });
    colorSection.createDiv({ cls: "pn-insp-label", text: "Branch & Border Color" });
    this.renderColorSwatches(colorSection, !isMulti ? primaryNode.style.branchColor : undefined, (c) => {
      this.commitChange(() => {
        for (const n of targets) {
          n.style.branchColor = c;
        }
      });
    });

    // 3. Fill Color
    const fillSection = body.createDiv({ cls: "pn-insp-section" });
    fillSection.createDiv({ cls: "pn-insp-label", text: "Fill Color" });
    this.renderColorSwatches(fillSection, !isMulti ? primaryNode.style.fillColor : undefined, (c) => {
      this.commitChange(() => {
        for (const n of targets) {
          n.style.fillColor = c;
        }
      });
    });

    // 4. Branch Line Style
    const lineSection = body.createDiv({ cls: "pn-insp-section" });
    lineSection.createDiv({ cls: "pn-insp-label", text: "Branch Line" });
    const seg = lineSection.createDiv({ cls: "pn-segmented" });
    const curLine = !isMulti ? primaryNode.style.lineStyle ?? this.doc.defaultLineStyle : null;
    for (const [val, label] of [
      ["tapered", "Tapered"],
      ["uniform", "Uniform"],
      ["dashed", "Dashed"]
    ] as Array<[BranchLineStyle, string]>) {
      const b = seg.createEl("button", {
        cls: `pn-seg-btn ${curLine === val ? "is-active" : ""}`,
        text: label
      });
      b.onclick = () => {
        this.commitChange(() => {
          for (const n of targets) {
            n.style.lineStyle = val;
          }
        });
      };
    }

    // 5. Task Toggle
    const taskSection = body.createDiv({ cls: "pn-insp-section" });
    const taskRow = taskSection.createDiv({ cls: "pn-insp-row" });
    taskRow.createSpan({ cls: "pn-insp-label", text: "Task Checkbox" });
    const allTasks = targets.every((n) => n.isTask);
    const taskToggle = taskRow.createEl("button", {
      cls: `pn-small-btn ${allTasks ? "is-active" : ""}`,
      text: allTasks ? "Enabled" : "Off"
    });
    taskToggle.onclick = () => {
      this.commitChange(() => {
        const nextVal = !allTasks;
        for (const n of targets) {
          n.isTask = nextVal || undefined;
          if (!nextVal) n.taskChecked = undefined;
        }
      });
    };

    // Single-node details (Visual Tags, Node Note, Connections)
    if (!isMulti) {
      const found = this.findNodeAndParent(primaryNode.id);
      const parent = found?.parent ?? null;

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

  private renderColorSwatches(
    parent: HTMLElement,
    activeColor: string | undefined,
    onPick: (color: string | undefined) => void
  ): void {
    const row = parent.createDiv({ cls: "pn-swatch-row" });
    const reset = row.createEl("button", {
      cls: `pn-swatch pn-swatch-reset ${!activeColor ? "is-active" : ""}`,
      text: "×",
      attr: { title: "Auto (Theme Default)" }
    });
    reset.onclick = () => onPick(undefined);

    for (const color of SWATCH_COLORS) {
      const sw = row.createEl("button", {
        cls: `pn-swatch ${activeColor === color ? "is-active" : ""}`,
        attr: { title: color }
      });
      sw.style.backgroundColor = color;
      sw.onclick = () => onPick(color);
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
      this.plugin.settings,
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
        new Notice(
          result.nodes.length > 0
            ? `Added ${result.nodes.length} AI branch${result.nodes.length === 1 ? "" : "es"}.`
            : "Updated node note with AI."
        );
      }
    );
    modal.open();
  }

  // ==================== INTERACTIONS: PAN, ZOOM, DRAG, KEYBOARD ====================

  private bindStageEvents(): void {
    this.hudEl.onpointerdown = (e) => e.stopPropagation();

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
          this.updateHudZoomText();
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
          this.updateHudZoomText();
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

    this.dragState = {
      mode: "node",
      nodeId: box.node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origDx: box.node.manualOffset?.dx ?? 0,
      origDy: box.node.manualOffset?.dy ?? 0,
      origRootPos: box.node.rootPosition ? { ...box.node.rootPosition } : { x: box.x, y: box.y },
      moved: false,
      dropTargetId: null,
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
    const found = this.findNodeAndParent(this.dragState.nodeId);
    if (!found) return;

    if (!found.parent) {
      const base = this.dragState.origRootPos ?? { x: 0, y: 0 };
      found.node.rootPosition = {
        x: base.x + dxWorld,
        y: base.y + dyWorld
      };
    } else {
      found.node.manualOffset = {
        dx: this.dragState.origDx + dxWorld,
        dy: this.dragState.origDy + dyWorld
      };
    }

    const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
    const layoutRes = computeLayout(this.doc, theme);
    this.boxes = layoutRes.boxes;
    this.boxMap = layoutRes.boxMap;
    this.renderCanvas(theme);

    const draggedBox = this.boxMap.get(this.dragState.nodeId);
    let dropTarget: LayoutNodeBox | null = null;

    if (draggedBox && !e.shiftKey && found.parent) {
      let bestDist = 78;
      for (const candidate of this.boxes) {
        if (candidate.node.id === this.dragState.nodeId) continue;
        if (candidate.node.id === found.parent.id) continue;
        if (this.isDescendant(this.dragState.nodeId, candidate.node.id)) continue;

        const d = Math.hypot(candidate.x - draggedBox.x, candidate.y - draggedBox.y);
        if (d < bestDist) {
          bestDist = d;
          dropTarget = candidate;
        }
      }
    }

    this.dragState.dropTargetId = dropTarget ? dropTarget.node.id : null;

    if (dropTarget && draggedBox) {
      const targetEl = this.htmlLayerEl.querySelector(`[data-node-id="${dropTarget.node.id}"]`);
      targetEl?.addClass("is-drop-target");

      const ghost = document.createElementNS(SVG_NS, "path");
      const branch = buildBranchPath(
        dropTarget.x,
        dropTarget.y,
        draggedBox.x,
        draggedBox.y,
        "dashed",
        1,
        this.doc.layout === "vertical"
      );
      ghost.setAttribute("d", branch.d);
      ghost.setAttribute("fill", "none");
      ghost.setAttribute("stroke", dropTarget.color);
      ghost.setAttribute("stroke-width", "2.5");
      ghost.setAttribute("stroke-dasharray", "6 4");
      this.svgEl.appendChild(ghost);
    }
  }

  private handleNodePointerUp(e: PointerEvent): void {
    if (!this.dragState || this.dragState.mode !== "node") return;
    if (!this.dragState.moved) {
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

    const { nodeId, dropTargetId } = this.dragState;

    if (dropTargetId) {
      this.reparentNode(nodeId, dropTargetId);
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
    const layoutRes = computeLayout(this.doc, theme);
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

    const isVertical = this.doc.layout === "vertical";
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
        ["mindmap", "Mind Map"],
        ["right", "Right Tree"],
        ["left", "Left Tree"],
        ["vertical", "Vertical"],
        ["radial", "Radial"]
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
        menu.addItem((item) =>
          item
            .setTitle(box.node.collapsed ? "Expand Branch" : "Collapse Branch")
            .setIcon(box.node.collapsed ? "chevrons-up-down" : "chevrons-down-up")
            .onClick(() => {
              this.commitChange(() => {
                box.node.collapsed = !box.node.collapsed;
              });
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

  private addChildToNode(
    parentId: string,
    side?: "left" | "right",
    dropWorldPos?: { x: number; y: number }
  ): void {
    const found = this.findNodeAndParent(parentId);
    if (!found) return;

    const isRootParent = this.doc.roots.some((r) => r.id === parentId);
    const newNode: MindNode = {
      id: createNodeId(),
      metaKey: "",
      text: "New Idea",
      origin:
        found.node.origin === "heading" && (found.node.headingLevel ?? 1) < 2
          ? "heading"
          : "list",
      headingLevel:
        found.node.origin === "heading" && (found.node.headingLevel ?? 1) < 2 ? 2 : undefined,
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
        const tempLayout = computeLayout(this.doc, theme);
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

  private reparentNode(nodeId: string, newParentId: string): void {
    const found = this.findNodeAndParent(nodeId);
    const target = this.findNodeAndParent(newParentId);
    if (!found || !target || !found.parent) return;
    if (this.isDescendant(nodeId, newParentId)) return;

    this.commitChange(() => {
      found.parent!.children = found.parent!.children.filter((c) => c.id !== nodeId);
      found.node.manualOffset = undefined;
      found.node.side = undefined;
      target.node.collapsed = false;
      target.node.children.push(found.node);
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
    const clearOffsets = (n: MindNode) => {
      n.manualOffset = undefined;
      for (const c of n.children) clearOffsets(c);
    };
    this.commitChange(() => {
      for (const r of this.doc.roots) {
        r.rootPosition = undefined;
        clearOffsets(r);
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

    if (fromBlur) {
      if (changed && found) {
        this.commitChange(() => {
          found.node.text = trimmed;
        }, false);
      }
      const theme = getThemeVariant(this.doc.theme, this.isDarkMode());
      const layoutRes = computeLayout(this.doc, theme);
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
    } else {
      this.renderAll();
    }
    this.stageEl.focus({ preventScroll: true });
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
    this.updateHudZoomText();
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
    this.updateHudZoomText();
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

  private panToNode(nodeId: string): void {
    const box = this.boxMap.get(nodeId);
    if (!box) return;
    const rect = this.stageEl.getBoundingClientRect();
    this.panX = rect.width / 2 - box.x * this.zoom;
    this.panY = rect.height / 2 - box.y * this.zoom;
    this.updateTransform();
  }
}

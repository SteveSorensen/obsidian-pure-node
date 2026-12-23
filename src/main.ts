import { MarkdownView, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, PureNodeSettings } from "./types";
import { ensurePureNodeFrontmatter, normalizeFolderPath, shouldAutoOpenAsPureNode } from "./parser";
import { PureNodeView, VIEW_TYPE_PURE_NODE } from "./view";
import { PureNodeSettingTab } from "./settings";

export default class PureNodePlugin extends Plugin {
  public settings: PureNodeSettings = { ...DEFAULT_SETTINGS };
  /** Tracks leaves where the user explicitly switched back to Markdown view */
  private markdownOverrideLeaves = new WeakMap<WorkspaceLeaf, string>();

  public async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_PURE_NODE, (leaf) => new PureNodeView(leaf, this));

    this.addSettingTab(new PureNodeSettingTab(this.app, this));

    // Ribbon icon to create a new mind map
    this.addRibbonIcon("git-fork", "New Pure Node Mind Map", async () => {
      await this.createNewMindMap();
    });

    // Command: Toggle between Mind Map view and Markdown view
    this.addCommand({
      id: "toggle-mindmap-view",
      name: "Toggle Mind Map / Markdown view",
      callback: async () => {
        const leaf = this.app.workspace.activeLeaf;
        if (!leaf) return;
        if (leaf.view.getViewType() === VIEW_TYPE_PURE_NODE) {
          await this.switchLeafToMarkdown(leaf);
        } else if (leaf.view instanceof MarkdownView && leaf.view.file) {
          await this.switchLeafToMindMap(leaf, leaf.view.file);
        }
      }
    });

    // Command: Create new Mind Map
    this.addCommand({
      id: "create-new-mindmap",
      name: "Create new Mind Map",
      callback: async () => {
        await this.createNewMindMap();
      }
    });

    // Command: Add pure-node: true to current note and open in Mind Map view
    this.addCommand({
      id: "enable-pure-node-on-note",
      name: "Enable Pure Node (pure-node: true) on current note",
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") {
          new Notice("Open a Markdown note first.");
          return;
        }
        const content = await this.app.vault.read(file);
        const updated = ensurePureNodeFrontmatter(content);
        if (updated !== content) {
          await this.app.vault.modify(file, updated);
        }
        const leaf = this.app.workspace.activeLeaf;
        if (leaf) {
          await this.switchLeafToMindMap(leaf, file);
        }
      }
    });

    // Add "Open as Mind Map" item to file context menu
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "md") {
          menu.addItem((item) => {
            item
              .setTitle("Open as Pure Node Mind Map")
              .setIcon("git-fork")
              .onClick(async () => {
                const leaf = this.app.workspace.getLeaf(false);
                await this.switchLeafToMindMap(leaf, file);
              });
          });
        }
      })
    );

    // Auto-open files with pure-node: true or inside the configured Mind Maps folder
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        this.attachMarkdownHeaderButtons();
        if (!leaf) return;
        this.maybeSwitchToPureNode(leaf);
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        this.attachMarkdownHeaderButtons();
        const leaf = this.app.workspace.getMostRecentLeaf();
        if (leaf) {
          this.maybeSwitchToPureNode(leaf);
        }
      })
    );

    // Add view header button on Markdown views to switch to Pure Node in one click
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.attachMarkdownHeaderButtons();
      })
    );

    this.app.workspace.onLayoutReady(() => {
      this.attachMarkdownHeaderButtons();
      const leaf = this.app.workspace.getMostRecentLeaf();
      if (leaf) {
        this.maybeSwitchToPureNode(leaf);
      }
    });
  }

  public onunload(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      leaf.view.containerEl
        .querySelectorAll(".pure-node-switch-action")
        .forEach((el) => el.remove());
    });
  }

  public async loadSettings(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PureNodeSettings> | null;
    const merged: PureNodeSettings = { ...DEFAULT_SETTINGS };
    if (raw) {
      for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof PureNodeSettings>) {
        if (raw[key] !== undefined) {
          (merged as unknown as Record<string, unknown>)[key] = raw[key];
        }
      }
    }
    merged.mindMapsFolder = normalizeFolderPath(merged.mindMapsFolder || "");
    this.settings = merged;
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  public async switchLeafToMindMap(leaf: WorkspaceLeaf, file: TFile): Promise<void> {
    this.markdownOverrideLeaves.delete(leaf);
    await leaf.setViewState({
      type: VIEW_TYPE_PURE_NODE,
      state: { file: file.path },
      active: true
    });
  }

  public async switchLeafToMarkdown(leaf: WorkspaceLeaf): Promise<void> {
    const view = leaf.view;
    const filePath = view instanceof PureNodeView && view.file ? view.file.path : "";
    if (filePath) {
      this.markdownOverrideLeaves.set(leaf, filePath);
    }
    await leaf.setViewState({
      type: "markdown",
      state: { file: filePath },
      active: true
    });
    this.attachMarkdownHeaderButtons();
  }

  private maybeSwitchToPureNode(leaf: WorkspaceLeaf): void {
    if (!(leaf.view instanceof MarkdownView)) return;
    const file = leaf.view.file;
    if (!file || file.extension !== "md") return;

    // Respect explicit user switch to Markdown for this file in this leaf
    if (this.markdownOverrideLeaves.get(leaf) === file.path) {
      return;
    }

    const cache = this.app.metadataCache.getFileCache(file);
    if (shouldAutoOpenAsPureNode(cache?.frontmatter, this.settings, file.path)) {
      void this.switchLeafToMindMap(leaf, file);
    }
  }

  private attachMarkdownHeaderButtons(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      const view = leaf.view;
      const existing = view.containerEl.querySelector(".pure-node-switch-action");
      if (existing) return;
      const btn = view.addAction("git-fork", "Open as Pure Node Mind Map", () => {
        void (async () => {
          if (view.file) {
            await view.save();
            await this.switchLeafToMindMap(leaf, view.file);
          }
        })();
      });
      btn.addClass("pure-node-switch-action");
    });
  }

  private async createNewMindMap(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    const configuredFolder = normalizeFolderPath(this.settings.mindMapsFolder);
    const folder = configuredFolder || activeFile?.parent?.path || "";
    if (configuredFolder && !this.app.vault.getAbstractFileByPath(configuredFolder)) {
      await this.app.vault.createFolder(configuredFolder);
    }
    const baseName = "Untitled Mind Map";
    let candidate = folder ? `${folder}/${baseName}.md` : `${baseName}.md`;
    let idx = 2;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      candidate = folder ? `${folder}/${baseName} ${idx++}.md` : `${baseName} ${idx++}.md`;
    }

    const initialContent = [
      "---",
      "pure-node: true",
      "---",
      "# **Central Idea**",
      "",
      "## **Main Branch 1**",
      "",
      "- Sub-idea A",
      "- Sub-idea B",
      "",
      "## **Main Branch 2**",
      "",
      "- [ ] First action item",
      "- Sub-idea C",
      ""
    ].join("\n");

    const file = await this.app.vault.create(candidate, initialContent);
    const leaf = this.app.workspace.getLeaf(false);
    await this.switchLeafToMindMap(leaf, file);
  }
}

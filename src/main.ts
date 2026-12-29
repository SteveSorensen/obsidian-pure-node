import { MarkdownView, Notice, Plugin, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { DEFAULT_SETTINGS, PureNodeSettings } from "./types";
import { ensurePureNodeFrontmatter, isFileInMindMapsFolder, normalizeFolderPath, shouldAutoOpenAsPureNode } from "./parser";
import { shouldAutoStandardizeFile, standardizeMarkdownText } from "./standardizer";
import { PureNodeView, VIEW_TYPE_PURE_NODE, setNativeStatusBarHidden } from "./view";
import { PureNodeSettingTab } from "./settings";

export default class PureNodePlugin extends Plugin {
  public settings: PureNodeSettings = { ...DEFAULT_SETTINGS };
  /** Tracks leaves where the user explicitly switched back to Markdown view */
  private markdownOverrideLeaves = new WeakMap<WorkspaceLeaf, string>();
  /** Tracks the last active Markdown file so we can auto-standardize mind maps when leaving */
  private lastActiveMarkdownFile: TFile | null = null;
  /** Debounced per-file timers for leave-Markdown standardization (avoids racing Linter's lintOnFileChange) */
  private pendingStandardizeTimers = new Map<string, number>();

  public async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_PURE_NODE, (leaf) => new PureNodeView(leaf, this));

    this.addSettingTab(new PureNodeSettingTab(this.app, this));

    // Ribbon icon to create a new mind map
    this.addRibbonIcon("git-fork", "New Pure Node Mind Map", async () => {
      await this.createNewMindMap();
    });

    // Command: Toggle Immersive Focus Mode
    this.addCommand({
      id: "toggle-focus-mode",
      name: "Toggle immersive focus mode",
      callback: () => {
        const pureView = this.app.workspace.getActiveViewOfType(PureNodeView);
        if (pureView) {
          pureView.toggleImmersiveMode();
        }
      }
    });

    // Command: Toggle between Mind Map view and Markdown view
    this.addCommand({
      id: "toggle-mindmap-view",
      name: "Toggle Mind Map / Markdown view",
      callback: async () => {
        const pureView = this.app.workspace.getActiveViewOfType(PureNodeView);
        if (pureView) {
          await this.switchLeafToMarkdown(pureView.leaf);
          return;
        }
        const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (mdView && mdView.file) {
          await this.switchLeafToMindMap(mdView.leaf, mdView.file);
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

    // Command: Kickstart Mind Map with AI
    this.addCommand({
      id: "kickstart-mindmap-ai",
      name: "Kickstart Mind Map with AI",
      callback: async () => {
        const pureView = this.app.workspace.getActiveViewOfType(PureNodeView);
        if (pureView) {
          pureView.openKickstartBar(true);
          return;
        }
        await this.createNewMindMap();
        const newView = this.app.workspace.getActiveViewOfType(PureNodeView);
        newView?.openKickstartBar(true);
      }
    });

    // Command: Add pure-node: true to current note and open in Mind Map view
    this.addCommand({
      id: "enable-mindmap-on-note",
      name: "Enable mind map on current note",
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") {
          new Notice("Open a Markdown note first.", 0);
          return;
        }
        const content = await this.app.vault.read(file);
        const updated = ensurePureNodeFrontmatter(content);
        if (updated !== content) {
          await this.app.vault.modify(file, updated);
        }
        const leaf =
          this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf ??
          this.app.workspace.getLeaf(false);
        await this.switchLeafToMindMap(leaf, file);
      }
    });

    // Command: Standardize current mind map
    this.addCommand({
      id: "standardize-current-mindmap",
      name: "Standardize current mind map",
      callback: async () => {
        const pureView = this.app.workspace.getActiveViewOfType(PureNodeView);
        if (pureView) {
          const changed = pureView.standardizeCurrentMap();
          new Notice(
            changed > 0
              ? `Standardized ${changed} ${changed === 1 ? "node" : "nodes"}.`
              : "Mind map is already standardized."
          );
          return;
        }
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") {
          new Notice("Open a mind map or Markdown note first.");
          return;
        }
        let changedCount = 0;
        await this.app.vault.process(file, (content) => {
          const result = standardizeMarkdownText(content, this.settings);
          changedCount = result.changedCount;
          return result.changedCount > 0 ? result.content : content;
        });
        if (changedCount > 0) {
          new Notice(
            `Standardized ${changedCount} ${changedCount === 1 ? "line" : "lines"} in ${file.basename}.`
          );
        } else {
          new Notice(`${file.basename} is already standardized.`);
        }
      }
    });

    // Command: Batch standardize all mind maps in the configured Mind Maps folder
    this.addCommand({
      id: "standardize-all-mindmaps",
      name: "Standardize all mind maps in folder",
      callback: async () => {
        await this.standardizeAllMindMapsInFolder();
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
        if (!leaf || !(leaf.view instanceof PureNodeView)) {
          if (document.body.hasClass("pn-immersive-mode")) {
            document.body.removeClass("pn-immersive-mode");
            setNativeStatusBarHidden(false);
          }
        }
        this.maybeStandardizePreviousMarkdownFile(leaf);
        this.attachMarkdownHeaderButtons();
        if (!leaf) return;
        this.maybeSwitchToPureNode(leaf);
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        this.attachMarkdownHeaderButtons();
        const leaf = this.app.workspace.getMostRecentLeaf();
        this.maybeStandardizePreviousMarkdownFile(leaf);
        if (leaf) {
          this.maybeSwitchToPureNode(leaf);
        }
      })
    );

    // Keep Mind Maps folder setting in sync if the folder (or a parent folder) is renamed or moved
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        void this.handleVaultFolderRename(file, oldPath);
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
    if (document.body.hasClass("pn-immersive-mode")) {
      document.body.removeClass("pn-immersive-mode");
      setNativeStatusBarHidden(false);
    }
    for (const timer of this.pendingStandardizeTimers.values()) {
      window.clearTimeout(timer);
    }
    this.pendingStandardizeTimers.clear();
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (!(leaf.view instanceof MarkdownView)) return;
      leaf.view.containerEl
        .querySelectorAll(".pure-node-switch-action")
        .forEach((el) => el.remove());
    });
  }

  public async loadSettings(): Promise<void> {
    const raw = (await this.loadData()) as Partial<PureNodeSettings> | null;
    const merged: PureNodeSettings = Object.assign({}, DEFAULT_SETTINGS, raw ?? {});
    merged.mindMapsFolder = normalizeFolderPath(merged.mindMapsFolder || "");
    this.settings = merged;
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async handleVaultFolderRename(file: TAbstractFile, oldPath: string): Promise<void> {
    if (!(file instanceof TFolder)) return;
    const oldNorm = normalizeFolderPath(oldPath);
    const newNorm = normalizeFolderPath(file.path);
    const cur = normalizeFolderPath(this.settings.mindMapsFolder || "");
    if (!oldNorm || !cur) return;

    let updated: string | null = null;
    if (cur.toLowerCase() === oldNorm.toLowerCase()) {
      updated = newNorm;
    } else if (cur.toLowerCase().startsWith(`${oldNorm.toLowerCase()}/`)) {
      updated = `${newNorm}${cur.slice(oldNorm.length)}`;
    }

    if (updated !== null && updated !== cur) {
      this.settings.mindMapsFolder = updated;
      await this.saveSettings();
      new Notice(`Pure Node: Mind Maps folder updated to "${updated}"`);
    }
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

  private maybeStandardizePreviousMarkdownFile(
    nextLeaf: WorkspaceLeaf | null
  ): void {
    const prevFile = this.lastActiveMarkdownFile;
    const nextFile =
      nextLeaf && nextLeaf.view instanceof MarkdownView ? nextLeaf.view.file : null;
    this.lastActiveMarkdownFile = nextFile;

    // Cancel any pending background standardization for the file the user just focused
    const focusedPath =
      nextLeaf?.view instanceof MarkdownView
        ? nextLeaf.view.file?.path
        : nextLeaf?.view instanceof PureNodeView
          ? nextLeaf.view.file?.path
          : undefined;
    if (focusedPath) {
      const existingTimer = this.pendingStandardizeTimers.get(focusedPath);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        this.pendingStandardizeTimers.delete(focusedPath);
      }
    }

    if (!prevFile) return;
    if (!shouldAutoStandardizeFile(prevFile.path, this.settings)) return;
    if (nextFile && nextFile.path === prevFile.path) return;
    // Skip if PureNodeView is now opening this exact file (setViewData handles it)
    if (
      nextLeaf &&
      nextLeaf.view instanceof PureNodeView &&
      nextLeaf.view.file?.path === prevFile.path
    ) {
      return;
    }

    const cache = this.app.metadataCache.getFileCache(prevFile);
    if (!shouldAutoOpenAsPureNode(cache?.frontmatter, this.settings, prevFile.path)) {
      return;
    }

    // Defer slightly so Obsidian Linter's lintOnFileChange completes first,
    // then apply atomically via vault.process() to prevent any write race.
    const prevPath = prevFile.path;
    const existing = this.pendingStandardizeTimers.get(prevPath);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }
    const timer = window.setTimeout(() => {
      this.pendingStandardizeTimers.delete(prevPath);
      // Skip if the user returned to this file in Markdown or PureNode view
      const activeFile = this.app.workspace.getActiveFile();
      if (activeFile && activeFile.path === prevPath) return;
      const target = this.app.vault.getAbstractFileByPath(prevPath);
      if (!(target instanceof TFile)) return;
      void this.app.vault.process(target, (content) => {
        const result = standardizeMarkdownText(content, this.settings);
        return result.changedCount > 0 ? result.content : content;
      });
    }, 500);
    this.pendingStandardizeTimers.set(prevPath, timer);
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

  public async createNewMindMap(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    const configuredFolder = normalizeFolderPath(this.settings.mindMapsFolder);
    const folder = configuredFolder || activeFile?.parent?.path || "";
    if (configuredFolder && !this.app.vault.getAbstractFileByPath(configuredFolder)) {
      await this.app.vault.createFolder(configuredFolder);
    }
    const baseName = "Untitled";
    let title = baseName;
    let candidate = folder ? `${folder}/${title}.md` : `${title}.md`;
    let idx = 2;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      title = `${baseName} ${idx++}`;
      candidate = folder ? `${folder}/${title}.md` : `${title}.md`;
    }

    const initialContent = [
      "---",
      "pure-node: true",
      "---",
      `# ${title}`,
      ""
    ].join("\n");

    const file = await this.app.vault.create(candidate, initialContent);
    const leaf = this.app.workspace.getLeaf(false);
    await this.switchLeafToMindMap(leaf, file);
  }

  public async standardizeAllMindMapsInFolder(): Promise<void> {
    const folder = normalizeFolderPath(this.settings.mindMapsFolder);
    if (!folder) {
      new Notice("Configure a Mind Maps folder in settings first.");
      return;
    }

    const mdFiles = this.app.vault
      .getMarkdownFiles()
      .filter((f) => isFileInMindMapsFolder(f.path, folder));

    if (mdFiles.length === 0) {
      new Notice(`No Markdown files found in ${folder}.`);
      return;
    }

    let updatedFiles = 0;
    let totalChanges = 0;

    for (const file of mdFiles) {
      let fileChanges = 0;
      await this.app.vault.process(file, (content) => {
        const result = standardizeMarkdownText(content, this.settings);
        fileChanges = result.changedCount;
        return result.changedCount > 0 ? result.content : content;
      });
      if (fileChanges > 0) {
        updatedFiles += 1;
        totalChanges += fileChanges;
      }
    }

    if (updatedFiles === 0) {
      new Notice(`All ${mdFiles.length} mind maps in ${folder} are already standardized.`);
    } else {
      new Notice(
        `Standardized ${updatedFiles} of ${mdFiles.length} mind maps (${totalChanges} ${totalChanges === 1 ? "change" : "changes"}).`
      );
    }
  }
}

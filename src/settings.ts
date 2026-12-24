import { AbstractInputSuggest, App, DropdownComponent, Notice, PluginSettingTab, Setting, TFolder } from "obsidian";
import type PureNodePlugin from "./main";
import { AiProvider, BranchLineStyle, DEFAULT_AI_MODELS, LayoutMode, NodeShape, ThemeId } from "./types";
import { normalizeFolderPath } from "./parser";
import { THEMES } from "./themes";
import { NODE_SHAPES } from "./shapes";
import { AiModelOption, isDesktopAiAvailable, listAvailableModels, testAiConnection } from "./ai";

class FolderSuggest extends AbstractInputSuggest<TFolder> {
  private inputEl: HTMLInputElement;
  private onSelectFolder: (folderPath: string) => void;

  constructor(
    app: App,
    inputEl: HTMLInputElement,
    onSelectFolder: (folderPath: string) => void
  ) {
    super(app, inputEl);
    this.inputEl = inputEl;
    this.onSelectFolder = onSelectFolder;
  }

  public getSuggestions(query: string): TFolder[] {
    const lowerQuery = query.trim().toLowerCase();
    const folders: TFolder[] = [];
    for (const file of this.app.vault.getAllLoadedFiles()) {
      if (file instanceof TFolder && file.path) {
        if (!lowerQuery || file.path.toLowerCase().includes(lowerQuery)) {
          folders.push(file);
        }
      }
    }
    folders.sort((a, b) => a.path.localeCompare(b.path));
    return folders;
  }

  public renderSuggestion(folder: TFolder, el: HTMLElement): void {
    el.setText(folder.path);
  }

  public selectSuggestion(folder: TFolder): void {
    this.inputEl.value = folder.path;
    this.onSelectFolder(folder.path);
    this.close();
  }
}

export class PureNodeSettingTab extends PluginSettingTab {
  private plugin: PureNodePlugin;
  private cachedModels: Partial<Record<AiProvider, AiModelOption[]>> = {};
  private modelFetchTimer: number | null = null;

  constructor(app: App, plugin: PureNodePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  public display(): void {
    this.render();
  }

  private render(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Pure Node").setHeading();

    new Setting(containerEl)
      .setName("Auto-open notes with pure-node: true")
      .setDesc("Automatically open Markdown files in Mind Map view when their YAML frontmatter includes pure-node: true.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoOpenPureNode)
          .onChange(async (value) => {
            this.plugin.settings.autoOpenPureNode = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Mind Maps folder")
      .setDesc("Automatically open Markdown files inside this folder (and its subfolders) in Mind Map view. Leave blank to disable.")
      .addText((text) => {
        text
          .setPlaceholder("e.g. Mind Maps")
          .setValue(this.plugin.settings.mindMapsFolder)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.mindMapsFolder = normalizeFolderPath(value);
              await this.plugin.saveSettings();
            })();
          });

        new FolderSuggest(this.app, text.inputEl, (folderPath) => {
          void (async () => {
            this.plugin.settings.mindMapsFolder = normalizeFolderPath(folderPath);
            await this.plugin.saveSettings();
          })();
        });
      });

    new Setting(containerEl)
      .setName("Show background alignment dots")
      .setDesc("Display a subtle dot grid on the mind map canvas (can also be toggled from the bottom-right HUD).")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showBackgroundDots)
          .onChange(async (value) => {
            this.plugin.settings.showBackgroundDots = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Default layout")
      .setDesc("Layout applied to new mind maps or notes without saved Pure Node layout metadata.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("mindmap", "Balanced Mind Map")
          .addOption("right", "Right Tree")
          .addOption("left", "Left Tree")
          .addOption("vertical", "Vertical Top-Down")
          .addOption("radial", "Radial")
          .setValue(this.plugin.settings.defaultLayout)
          .onChange(async (value) => {
            this.plugin.settings.defaultLayout = value as LayoutMode;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Default theme")
      .setDesc("Color palette for branches and nodes (adapts automatically to Obsidian light/dark mode).")
      .addDropdown((dropdown) => {
        for (const theme of Object.values(THEMES)) {
          dropdown.addOption(theme.id, theme.name);
        }
        dropdown
          .setValue(this.plugin.settings.defaultTheme)
          .onChange(async (value) => {
            this.plugin.settings.defaultTheme = value as ThemeId;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Default node shape")
      .setDesc("Default visual shape for nodes that do not have an individual shape override.")
      .addDropdown((dropdown) => {
        for (const shape of NODE_SHAPES) {
          dropdown.addOption(shape.id, shape.label);
        }
        dropdown
          .setValue(this.plugin.settings.defaultShape)
          .onChange(async (value) => {
            this.plugin.settings.defaultShape = value as NodeShape;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Default branch line style")
      .setDesc("MindNode-style tapered organic branches, uniform strokes, or dashed lines.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("tapered", "Tapered (MindNode)")
          .addOption("uniform", "Uniform")
          .addOption("dashed", "Dashed")
          .setValue(this.plugin.settings.defaultLineStyle)
          .onChange(async (value) => {
            this.plugin.settings.defaultLineStyle = value as BranchLineStyle;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show Outline panel by default")
      .setDesc("Open the synchronized Outline sidebar automatically when opening a mind map.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showOutlineByDefault)
          .onChange(async (value) => {
            this.plugin.settings.showOutlineByDefault = value;
            await this.plugin.saveSettings();
          })
      );

    if (isDesktopAiAvailable()) {
      this.renderAiSettings(containerEl);
    }
  }

  private renderAiSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("AI Power Features (Desktop Only)").setHeading();

    const currentProvider: AiProvider = this.plugin.settings.aiProvider || "gemini";
    let modelDropdown: DropdownComponent | null = null;
    let modelSetting: Setting | null = null;

    const populateModelDropdown = (models: AiModelOption[], loading = false, errorMsg = "") => {
      if (!modelDropdown || !modelSetting) return;
      modelDropdown.selectEl.empty();

      const savedModel =
        (this.plugin.settings.aiModel || "").trim() || DEFAULT_AI_MODELS[currentProvider];

      if (loading) {
        modelDropdown.addOption(savedModel, "Loading available models...");
        modelDropdown.setValue(savedModel);
        modelSetting.setDesc("Fetching live model list from your provider...");
        return;
      }

      if (errorMsg) {
        modelDropdown.addOption(savedModel, `${savedModel} (default)`);
        modelDropdown.setValue(savedModel);
        modelSetting.setDesc(`Could not load models: ${errorMsg}`);
        return;
      }

      if (models.length === 0) {
        modelDropdown.addOption(savedModel, `${savedModel} (default)`);
        modelDropdown.setValue(savedModel);
        modelSetting.setDesc("Enter your API key above to load live available models.");
        return;
      }

      const ids = new Set(models.map((m) => m.id));
      if (!ids.has(savedModel)) {
        modelDropdown.addOption(savedModel, `${savedModel} (current)`);
      }
      for (const m of models) {
        modelDropdown.addOption(m.id, m.label);
      }
      modelDropdown.setValue(savedModel);
      modelSetting.setDesc(`${models.length} models available for ${currentProvider}.`);
    };

    const fetchModelsForCurrentKey = async (force = false) => {
      const key = (this.plugin.settings.aiApiKey || "").trim();
      if (!key) {
        populateModelDropdown([]);
        return;
      }
      const cached = this.cachedModels[currentProvider];
      if (!force && cached && cached.length > 0) {
        populateModelDropdown(cached);
        return;
      }
      populateModelDropdown([], true);
      try {
        const models = await listAvailableModels(currentProvider, key);
        this.cachedModels[currentProvider] = models;
        if (models.length > 0 && !models.some((m) => m.id === this.plugin.settings.aiModel)) {
          this.plugin.settings.aiModel = models[0].id;
          await this.plugin.saveSettings();
        }
        populateModelDropdown(models);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        populateModelDropdown([], false, msg);
      }
    };

    new Setting(containerEl)
      .setName("AI Provider")
      .setDesc("Choose which AI provider powers Pure Node AI brainstorming, branch expansion, and task breakdown.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("gemini", "Google Gemini")
          .addOption("openai", "OpenAI")
          .addOption("anthropic", "Anthropic Claude")
          .setValue(currentProvider)
          .onChange(async (value) => {
            const nextProvider = value as AiProvider;
            this.plugin.settings.aiProvider = nextProvider;
            this.plugin.settings.aiModel = DEFAULT_AI_MODELS[nextProvider];
            delete this.cachedModels[nextProvider];
            await this.plugin.saveSettings();
            this.render();
          })
      );

    new Setting(containerEl)
      .setName("API Key")
      .setDesc("Stored locally in this plugin's settings. Paste a key to load available models and unlock the AI button.")
      .addText((text) => {
        text.inputEl.type = "password";
        text.inputEl.autocomplete = "off";
        text
          .setPlaceholder("Paste your API key...")
          .setValue(this.plugin.settings.aiApiKey || "")
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.aiApiKey = value.trim();
              delete this.cachedModels[currentProvider];
              await this.plugin.saveSettings();

              if (this.modelFetchTimer !== null) {
                window.clearTimeout(this.modelFetchTimer);
              }
              if (!this.plugin.settings.aiApiKey) {
                populateModelDropdown([]);
              } else {
                this.modelFetchTimer = window.setTimeout(() => {
                  void fetchModelsForCurrentKey(true);
                }, 600);
              }
            })();
          });
      });

    modelSetting = new Setting(containerEl)
      .setName("Model")
      .setDesc("Available models will load automatically after entering your API key.")
      .addDropdown((dd) => {
        modelDropdown = dd;
        dd.onChange((value) => {
          if (!value) return;
          void (async () => {
            this.plugin.settings.aiModel = value;
            await this.plugin.saveSettings();
          })();
        });
      })
      .addExtraButton((btn) =>
        btn
          .setIcon("refresh-cw")
          .setTooltip("Refresh available models")
          .onClick(() => {
            void fetchModelsForCurrentKey(true);
          })
      );

    if ((this.plugin.settings.aiApiKey || "").trim()) {
      void fetchModelsForCurrentKey(false);
    } else {
      populateModelDropdown([]);
    }

    const testSetting = new Setting(containerEl)
      .setName("Test connection")
      .setDesc("Verify your provider, model, and API key.");
    const statusEl = testSetting.descEl.createDiv({ cls: "pn-ai-test-status" });
    testSetting.addButton((btn) =>
      btn
        .setButtonText("Test API Key")
        .setCta()
        .onClick(() => {
          void (async () => {
            if (!this.plugin.settings.aiApiKey?.trim()) {
              statusEl.setText("Enter an API key first.");
              statusEl.removeClass("is-ok");
              statusEl.addClass("is-err");
              return;
            }
            btn.setDisabled(true);
            btn.setButtonText("Testing...");
            statusEl.setText("Contacting provider...");
            statusEl.removeClass("is-ok", "is-err");
            const res = await testAiConnection(this.plugin.settings);
            btn.setDisabled(false);
            btn.setButtonText("Test API Key");
            statusEl.setText(res.message);
            statusEl.toggleClass("is-ok", res.ok);
            statusEl.toggleClass("is-err", !res.ok);
            new Notice(res.ok ? res.message : `AI test failed: ${res.message}`, 4000);
          })();
        })
    );
  }
}

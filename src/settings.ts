import {
  AbstractInputSuggest,
  App,
  DropdownComponent,
  Notice,
  PluginSettingTab,
  Setting,
  SettingDefinitionItem,
  TFolder
} from "obsidian";
import type PureNodePlugin from "./main";
import {
  AiProvider,
  BorderWeight,
  BranchLineStyle,
  DEFAULT_AI_MODELS,
  LayoutMode,
  MapFontId,
  MapShadowLevel,
  NodeShape,
  ThemeId
} from "./types";
import { normalizeFolderPath } from "./parser";
import { MAP_FONTS, THEMES } from "./themes";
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

  public getControlValue(key: string): unknown {
    const s = this.plugin.settings;
    if (key === "autoOpenPureNode") return s.autoOpenPureNode;
    if (key === "showBackgroundDots") return s.showBackgroundDots;
    if (key === "showBranchCounts") return s.showBranchCounts !== false;
    if (key === "showOutlineGuides") return Boolean(s.showOutlineGuides);
    if (key === "hideCompletedTasks") return Boolean(s.hideCompletedTasks);
    if (key === "defaultLayout") return s.defaultLayout;
    if (key === "defaultTheme") return s.defaultTheme;
    if (key === "defaultFont") return s.defaultFont || "default";
    if (key === "defaultShape") return s.defaultShape;
    if (key === "defaultLineStyle") return s.defaultLineStyle;
    if (key === "defaultShadow") return s.defaultShadow || "soft";
    if (key === "defaultBorderWeight") return s.defaultBorderWeight || "normal";
    if (key === "showOutlineByDefault") return s.showOutlineByDefault;
    if (key === "autoStandardizeOnSave") return s.autoStandardizeOnSave;
    if (key === "standardizeTitleCase") return s.standardizeTitleCase;
    if (key === "standardizeHeadingsToBullets") return s.standardizeHeadingsToBullets;
    if (key === "aiProvider") return s.aiProvider || "gemini";
    return undefined;
  }

  public async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === "autoOpenPureNode") {
      this.plugin.settings.autoOpenPureNode = Boolean(value);
    } else if (key === "showBackgroundDots") {
      this.plugin.settings.showBackgroundDots = Boolean(value);
    } else if (key === "showBranchCounts") {
      this.plugin.settings.showBranchCounts = Boolean(value);
    } else if (key === "showOutlineGuides") {
      this.plugin.settings.showOutlineGuides = Boolean(value);
    } else if (key === "hideCompletedTasks") {
      this.plugin.settings.hideCompletedTasks = Boolean(value);
    } else if (key === "defaultLayout") {
      this.plugin.settings.defaultLayout = value as LayoutMode;
    } else if (key === "defaultTheme") {
      this.plugin.settings.defaultTheme = value as ThemeId;
    } else if (key === "defaultFont") {
      this.plugin.settings.defaultFont = value as MapFontId;
    } else if (key === "defaultShape") {
      this.plugin.settings.defaultShape = value as NodeShape;
    } else if (key === "defaultLineStyle") {
      this.plugin.settings.defaultLineStyle = value as BranchLineStyle;
    } else if (key === "defaultShadow") {
      this.plugin.settings.defaultShadow = value as MapShadowLevel;
    } else if (key === "defaultBorderWeight") {
      this.plugin.settings.defaultBorderWeight = value as BorderWeight;
    } else if (key === "showOutlineByDefault") {
      this.plugin.settings.showOutlineByDefault = Boolean(value);
    } else if (key === "autoStandardizeOnSave") {
      this.plugin.settings.autoStandardizeOnSave = Boolean(value);
    } else if (key === "standardizeTitleCase") {
      this.plugin.settings.standardizeTitleCase = Boolean(value);
    } else if (key === "standardizeHeadingsToBullets") {
      this.plugin.settings.standardizeHeadingsToBullets = Boolean(value);
    } else if (key === "aiProvider") {
      const nextProvider = value as AiProvider;
      this.plugin.settings.aiProvider = nextProvider;
      this.plugin.settings.aiModel = DEFAULT_AI_MODELS[nextProvider];
      delete this.cachedModels[nextProvider];
      await this.plugin.saveSettings();
      this.update();
      return;
    }
    await this.plugin.saveSettings();
  }

  public getSettingDefinitions(): SettingDefinitionItem[] {
    const themeOptions: Record<string, string> = {};
    for (const theme of Object.values(THEMES)) {
      themeOptions[theme.id] = theme.name;
    }

    const shapeOptions: Record<string, string> = {};
    for (const shape of NODE_SHAPES) {
      shapeOptions[shape.id] = shape.label;
    }

    const fontOptions: Record<string, string> = {};
    for (const font of MAP_FONTS) {
      fontOptions[font.id] = font.label;
    }

    const items: SettingDefinitionItem[] = [
      {
        name: "Auto-open notes with Pure Node data",
        desc: "Automatically open Markdown files in Mind Map view when their YAML frontmatter includes pure-node: true or pure-node-data.",
        control: {
          type: "toggle",
          key: "autoOpenPureNode",
          defaultValue: true
        }
      },
      {
        name: "Mind Maps folder",
        desc: "Automatically open Markdown files inside this folder (and its subfolders) in Mind Map view. Leave blank to disable.",
        render: (setting: Setting) => {
          setting.addText((text) => {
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
        }
      },
      {
        type: "group",
        heading: "New Map Defaults",
        items: [
          {
            name: "Default layout",
            desc: "Layout applied to new mind maps or notes without saved layout metadata.",
            control: {
              type: "dropdown",
              key: "defaultLayout",
              defaultValue: "mindmap",
              options: {
                mindmap: "Map (Balanced)",
                right: "Right",
                left: "Left",
                radial: "Radial",
                line: "Line",
                logic: "Logic",
                vertical: "Tree",
                orgchart: "Org Chart",
                flowchart: "Flowchart",
                timeline: "Timeline",
                fishbone: "Fishbone",
                columns: "Columns"
              }
            }
          },
          {
            name: "Default theme",
            desc: "Color palette for branches and nodes (adapts automatically to light and dark mode).",
            control: {
              type: "dropdown",
              key: "defaultTheme",
              defaultValue: "classic",
              options: themeOptions
            }
          },
          {
            name: "Default font",
            desc: "Canvas font applied to new mind maps or notes without a saved font override.",
            control: {
              type: "dropdown",
              key: "defaultFont",
              defaultValue: "default",
              options: fontOptions
            }
          },
          {
            name: "Default node shape",
            desc: "Default visual shape for nodes that do not have an individual shape override.",
            control: {
              type: "dropdown",
              key: "defaultShape",
              defaultValue: "rounded",
              options: shapeOptions
            }
          },
          {
            name: "Default branch line style",
            desc: "Tapered organic branches, uniform strokes, or dashed lines.",
            control: {
              type: "dropdown",
              key: "defaultLineStyle",
              defaultValue: "tapered",
              options: {
                tapered: "Tapered",
                uniform: "Uniform",
                dashed: "Dashed"
              }
            }
          },
          {
            name: "Default node shadow",
            desc: "Elevation shadow preset applied to new mind maps.",
            control: {
              type: "dropdown",
              key: "defaultShadow",
              defaultValue: "soft",
              options: {
                off: "Off",
                soft: "Soft",
                raised: "Raised"
              }
            }
          },
          {
            name: "Default border thickness",
            desc: "Map-wide shape border thickness applied to new mind maps.",
            control: {
              type: "dropdown",
              key: "defaultBorderWeight",
              defaultValue: "normal",
              options: {
                thin: "Thin",
                normal: "Normal",
                bold: "Bold"
              }
            }
          },
          {
            name: "Show background alignment dots",
            desc: "Display a subtle dot grid on new mind maps.",
            control: {
              type: "toggle",
              key: "showBackgroundDots",
              defaultValue: true
            }
          },
          {
            name: "Show collapsed branch counts",
            desc: "Display hidden child count badges on collapsed nodes in new mind maps.",
            control: {
              type: "toggle",
              key: "showBranchCounts",
              defaultValue: true
            }
          },
          {
            name: "Show Outline panel by default",
            desc: "Open the synchronized Outline sidebar automatically when opening a mind map.",
            control: {
              type: "toggle",
              key: "showOutlineByDefault",
              defaultValue: false
            }
          },
          {
            name: "Default Outline color",
            desc: "Default background color for the Outline sidebar on new mind maps (can be overridden per map). Reset to follow your Obsidian theme.",
            render: (setting: Setting) => {
              const fallbackHex = document.body.classList.contains("theme-dark")
                ? "#1e1e1e"
                : "#f5f5f5";
              setting.addColorPicker((picker) => {
                picker
                  .setValue(this.plugin.settings.outlineColor || fallbackHex)
                  .onChange((value) => {
                    void (async () => {
                      this.plugin.settings.outlineColor = value;
                      await this.plugin.saveSettings();
                    })();
                  });
              });
              if (this.plugin.settings.outlineColor) {
                setting.addExtraButton((btn) => {
                  btn
                    .setIcon("rotate-ccw")
                    .setTooltip("Reset to Obsidian theme default")
                    .onClick(() => {
                      void (async () => {
                        this.plugin.settings.outlineColor = undefined;
                        await this.plugin.saveSettings();
                        this.update();
                      })();
                    });
                });
              }
            }
          },
          {
            name: "Show Outline indentation guides",
            desc: "Display vertical indentation lines in the Outline sidebar on new mind maps.",
            control: {
              type: "toggle",
              key: "showOutlineGuides",
              defaultValue: false
            }
          },
          {
            name: "Hide completed tasks by default",
            desc: "Hide checked tasks and fully completed branches on new mind maps.",
            control: {
              type: "toggle",
              key: "hideCompletedTasks",
              defaultValue: false
            }
          }
        ]
      },
      {
        type: "group",
        heading: "Markdown Standardization",
        items: [
          {
            name: "Auto-standardize outside Mind Maps folder",
            desc: "Files inside your configured Mind Maps folder automatically apply enabled rules below in both Mind Map and Markdown views. Enable this to also auto-standardize mind maps saved elsewhere.",
            control: {
              type: "toggle",
              key: "autoStandardizeOnSave",
              defaultValue: false
            }
          },
          {
            name: "Title Case node text",
            desc: "Convert heading and bullet text to Title Case while preserving [[wikilinks]], inline code, URLs, tags, and acronyms.",
            control: {
              type: "toggle",
              key: "standardizeTitleCase",
              defaultValue: true
            }
          },
          {
            name: "Auto Outline",
            desc: "Automatically keep roots (#), section headings (##), bullets (- ), and tasks (- [ ]) cleanly structured in Markdown.",
            control: {
              type: "toggle",
              key: "standardizeHeadingsToBullets",
              defaultValue: true
            }
          },
          {
            name: "Preserved words & acronyms",
            desc: "Comma-separated acronyms or brand names whose exact casing should be preserved (e.g. PTSD, ADHD, HOA, 401K, iPad).",
            render: (setting: Setting) => {
              setting.addTextArea((area) => {
                area
                  .setPlaceholder("PTSD, ADHD, OCD, HOA, 401K")
                  .setValue(this.plugin.settings.standardizeCustomWords || "")
                  .onChange((value) => {
                    void (async () => {
                      this.plugin.settings.standardizeCustomWords = value;
                      await this.plugin.saveSettings();
                    })();
                  });
                area.inputEl.rows = 2;
              });
            }
          }
        ]
      }
    ];

    if (isDesktopAiAvailable()) {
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

      items.push({
        type: "group",
        heading: "AI Power Features (Desktop Only)",
        items: [
          {
            name: "AI Provider",
            desc: "Choose which AI provider powers brainstorming, branch expansion, and task breakdown.",
            control: {
              type: "dropdown",
              key: "aiProvider",
              defaultValue: "gemini",
              options: {
                gemini: "Google Gemini",
                openai: "OpenAI",
                anthropic: "Anthropic Claude"
              }
            }
          },
          {
            name: "API Key",
            desc: "Stored locally in this plugin's settings. Paste a key to load available models and unlock the AI button.",
            render: (setting: Setting) => {
              setting.addText((text) => {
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
            }
          },
          {
            name: "Model",
            desc: "Available models will load automatically after entering your API key.",
            render: (setting: Setting) => {
              modelSetting = setting;
              setting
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
            }
          },
          {
            name: "Test connection",
            desc: "Verify your provider, model, and API key.",
            render: (setting: Setting) => {
              const statusEl = setting.descEl.createDiv({ cls: "pn-ai-test-status" });
              setting.addButton((btn) =>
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
                      if (!res.ok) new Notice(`AI test failed: ${res.message}`, 0);
                    })();
                  })
              );
            }
          }
        ]
      });
    }

    return items;
  }
}

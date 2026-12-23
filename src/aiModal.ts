import { App, Modal, Notice } from "obsidian";
import { AiNodeDraft, isAiEnabled, runMindMapAiPrompt } from "./ai";
import { MindNode, PureNodeSettings } from "./types";

export class PureNodeAiModal extends Modal {
  private settings: PureNodeSettings;
  private selectedNode: MindNode;
  private roots: MindNode[];
  private onApply: (result: { nodes: AiNodeDraft[]; note?: string }) => void;

  constructor(
    app: App,
    settings: PureNodeSettings,
    selectedNode: MindNode,
    roots: MindNode[],
    onApply: (result: { nodes: AiNodeDraft[]; note?: string }) => void
  ) {
    super(app);
    this.settings = settings;
    this.selectedNode = selectedNode;
    this.roots = roots;
    this.onApply = onApply;
  }

  public onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("pn-ai-modal");

    contentEl.createEl("h2", { text: "Pure Node AI" });

    if (!isAiEnabled(this.settings)) {
      contentEl.createEl("p", {
        text: "Add an API key (Google Gemini, OpenAI, or Anthropic Claude) in Settings → Pure Node → AI Power Features to unlock AI brainstorming, branch expansion, and action-item generation."
      });
      const closeBtn = contentEl.createEl("button", {
        cls: "mod-cta",
        text: "Got it"
      });
      closeBtn.onclick = () => this.close();
      return;
    }

    const targetLabel = this.selectedNode.text.replace(/\*\*/g, "");
    contentEl.createDiv({
      cls: "pn-ai-target",
      text: `Target node: ${targetLabel}`
    });

    const quickRow = contentEl.createDiv({ cls: "pn-ai-quick-row" });
    const promptInput = contentEl.createEl("textarea", {
      cls: "pn-ai-textarea",
      attr: {
        placeholder: "Describe what to generate (e.g., 'Brainstorm 5 sub-ideas', 'Break into actionable tasks', 'Add counter-arguments')..."
      }
    });

    const quickPrompts: Array<[string, string]> = [
      ["Expand Branch", "Brainstorm 5 concise, distinct child ideas to expand this topic."],
      ["Actionable Tasks", "Break this node into 4 to 6 concrete, actionable task items with isTask: true."],
      ["Pros & Cons", "Create two child branches: 'Pros' and 'Cons', each with 3 concise child points."],
      ["Draft Node Note", "Write a concise 2-3 sentence summary note for the selected node (set 'note' and leave 'nodes' empty)."]
    ];

    for (const [label, preset] of quickPrompts) {
      const btn = quickRow.createEl("button", {
        cls: "pn-small-btn",
        text: label
      });
      btn.onclick = () => {
        promptInput.value = preset;
        void runPrompt();
      };
    }

    const statusEl = contentEl.createDiv({ cls: "pn-ai-status" });
    const footer = contentEl.createDiv({ cls: "pn-ai-footer" });

    const cancelBtn = footer.createEl("button", { text: "Cancel" });
    cancelBtn.onclick = () => this.close();

    const runBtn = footer.createEl("button", {
      cls: "mod-cta",
      text: "Generate"
    });

    const runPrompt = async () => {
      const instruction = promptInput.value.trim();
      if (!instruction) {
        new Notice("Enter a prompt or pick a quick action.");
        return;
      }
      runBtn.disabled = true;
      runBtn.setText("Generating...");
      statusEl.setText(`Contacting ${this.settings.aiProvider}...`);
      try {
        const result = await runMindMapAiPrompt(
          this.settings,
          instruction,
          this.selectedNode,
          this.roots
        );
        if (result.nodes.length === 0 && !result.note) {
          statusEl.setText("AI returned no changes. Try rephrasing your prompt.");
          runBtn.disabled = false;
          runBtn.setText("Generate");
          return;
        }
        this.onApply(result);
        this.close();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        statusEl.setText(`Error: ${msg}`);
        runBtn.disabled = false;
        runBtn.setText("Generate");
      }
    };

    runBtn.onclick = () => void runPrompt();
    promptInput.onkeydown = (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void runPrompt();
      }
    };

    window.requestAnimationFrame(() => promptInput.focus());
  }

  public onClose(): void {
    this.contentEl.empty();
  }
}

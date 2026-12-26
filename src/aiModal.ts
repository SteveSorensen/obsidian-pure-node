import { App } from "obsidian";
import type PureNodePlugin from "./main";
import { AiNodeDraft, runMindMapAiPrompt } from "./ai";
import { MindNode } from "./types";
import { PureAiModal } from "./aiKit/pureAiModal";
import { PureAiSkill } from "./aiKit/pureAiTypes";

export const MIND_MAP_AI_SKILLS: PureAiSkill[] = [
  {
    id: "kickstart",
    label: "Kickstart Full Map",
    prompt: "Create a complete, well-structured mind map with 4 to 6 thematic main branches and concise sub-items.",
  },
  {
    id: "expand",
    label: "Expand Branch (5 Sub-Ideas)",
    prompt: "Brainstorm 5 concise, distinct child ideas to expand this topic based on the full document.",
  },
  {
    id: "themes",
    label: "Organize & Group Themes",
    prompt:
      "Analyze the full document and create 3 to 5 clear thematic sub-branches under this node, each with 2 to 4 concise child points.",
  },
  {
    id: "tasks",
    label: "Break into Actionable Tasks",
    prompt: "Break this node into 4 to 6 concrete, actionable task items with isTask: true.",
  },
  {
    id: "takeaways",
    label: "Key Takeaways from File",
    prompt:
      "Distill the 5 to 7 most important insights or takeaways from the entire document as concise child nodes (with brief supporting notes where helpful).",
  },
  {
    id: "pros-cons",
    label: "Pros & Cons Analysis",
    prompt:
      "Create two child branches: 'Pros' and 'Cons', each with 3 to 4 crisp, high-signal points based on the full document.",
  },
  {
    id: "blind-spots",
    label: "Find Blind Spots & Risks",
    prompt:
      "Identify 4 to 5 overlooked assumptions, counter-arguments, gaps, or risks in this map and return them as concise child nodes.",
  },
  {
    id: "root-cause",
    label: "Root Cause Analysis",
    prompt:
      "Trace 3 primary root causes for this topic, each nested 1 to 2 levels deep with contributing factors.",
  },
  {
    id: "questions",
    label: "Questions to Explore",
    prompt: "Generate 5 sharp, thought-provoking follow-up questions to deepen thinking on this branch.",
  },
  {
    id: "synthesize-note",
    label: "Synthesize Paragraph Note",
    prompt:
      "Write a concise 2 to 4 sentence summary paragraph for the selected node based on the full document (set 'note' and leave 'nodes' empty).",
  },
];

export class PureNodeAiModal extends PureAiModal {
  constructor(
    app: App,
    plugin: PureNodePlugin,
    selectedNode: MindNode,
    roots: MindNode[],
    onApply: (result: { nodes: AiNodeDraft[]; note?: string }) => void
  ) {
    const targetLabel = selectedNode.text.replace(/\*\*/g, "").trim();
    super(app, {
      title: "Pure Node AI",
      targetLabel: "Branch",
      targetValue: targetLabel,
      placeholder: "Pick an AI Skill above or describe what to generate, summarize, or reorganize...",
      settings: plugin.settings,
      saveSettings: () => plugin.saveSettings(),
      defaultSkills: MIND_MAP_AI_SKILLS,
      onRun: async (instruction) => {
        const result = await runMindMapAiPrompt(plugin.settings, instruction, selectedNode, roots);
        if (result.nodes.length === 0 && !result.note) {
          return { emptyMessage: "AI returned no changes. Try rephrasing your prompt." };
        }
        onApply(result);
        return { close: true };
      },
    });
  }
}

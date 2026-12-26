# Pure Node

Pure Node is a visual mind mapping, brainstorming, and outlining plugin for Obsidian—inspired by MindNode, XMind, and FreeMind—built directly on clean, portable Markdown files. Every mind map is a standard Markdown note—headings, bullets, numbered lists, `- [ ]` tasks, `[[wikilinks]]`, and paragraph notes—paired with a live visual canvas supporting 12 node shapes, 12 layouts across Mind Maps (`Map`, `Right`, `Left`, `Radial`, `Brace`, `Logic`) and Diagrams (`Tree`, `Org Chart`, `Flowchart`, `Timeline`, `Fishbone`, `Columns`), tapered organic branches, freeform drag-and-reparent, a live Outline sidebar, and optional desktop-only AI tools with editable skills. Pure Node works completely standalone on any note in your vault and integrates seamlessly with **Pure Tasks** and the rest of the **Pure** plugin suite.

[![Buy me a coffee](assets/buy-me-a-coffee.svg)](https://buymeacoffee.com/stevesorensen)

![Pure Node Visual Mind Map](assets/mind-map-view.png)

## Installation

1. Open Obsidian and go to **Settings > Community plugins** (enable Community plugins if needed).
2. Click **Browse**, search for **Pure Node**, and click **Install**.
3. Click **Enable**, then open any Markdown note and click the mind-map icon in the note header (or run **Pure Node: Open as mind map** from the Command Palette).

> **Manual install:** Copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/pure-node/`, then reload Obsidian and enable **Pure Node**.

## Visual Mind Mapping on Plain Markdown

Pure Node never locks your ideas inside a proprietary file format. Your outline stays 100% readable Markdown—compatible with Obsidian Search, Backlinks, Graph View, Properties, and Dataview—while visual styling (shapes, fills, manual drag positions, layout, theme, and cross-connections) is stored cleanly in a hidden `%% pure-node-data %%` Obsidian comment block.

- **Pattern-aware outline editing:** Adding new nodes automatically matches your note's existing Markdown structure (headings, bullets, numbered lists, or `- [ ]` tasks), and renaming the primary root node renames the underlying `.md` file.
- **Interactive tasks & folding:** Check off `- [ ]` tasks directly on the canvas, fold any branch with live hidden-child count badges, and hide completed tasks (plus branches whose tasks are all complete) with one toggle.
- **Freeform dragging & dwell-to-reparent:** Drag any node into open space to override auto-layout, drag and hold briefly over another node to re-parent it (works with multi-selected nodes too), or detach branches into independent floating roots.
- **Zero-friction switching:** Auto-opens notes with `pure-node: true` or files inside your configured Mind Maps folder, and lets you switch any note in your vault between Markdown, Mind Map, and Pure Tasks in one click.

## Live Outline Sidebar

Click the edge toggle on the left of the canvas to open the resizable **Outline** sidebar synced live with your mind map.

![Pure Node Live Outline Sidebar](assets/outline-view.png)

- **Side-by-side editing & reordering:** Expand/collapse branches, toggle task checkboxes, click `[[wikilinks]]` directly to navigate, and reorder or indent/outdent nodes with inline `↑ ↓ ← →` controls.
- **Customizable contrast:** Pick any custom **Outline Color** (light or dark) with automatic high-contrast text and controls, drag the sidebar border to resize (double-click to reset), and toggle optional **Outline Lines**.

## Layouts, Themes & Map Controls

Open **View Options > Map** from the top-right toolbar to customize the structure and appearance of your entire map.

![Pure Node Map Inspector](assets/map-inspector.png)

- **12 automatic layouts:** Switch instantly via the visual **Layout** dropdown between 6 **Mind Maps** (**Map**, **Right**, **Left**, **Radial**, **Brace**, **Logic**) and 6 **Diagrams** (**Tree**, **Org Chart**, **Flowchart** with orthogonal arrows and loop routing, **Timeline**, **Fishbone**, and **Columns**), with a one-click **Tidy** button that cleanly spaces nodes (accounting for Halo Rings and shapes).
- **Depth & focus controls:** Limit visible heading/outline depth (`1`–`6` or `All`), isolate the active branch with **Focus Mode**, dim UI chrome with **Zen Mode**, or toggle **Hide Completed Tasks**, **Branch Counts**, **Background Dots**, and **Raised Shadow**.
- **Themes & per-map Appearance:** Choose from built-in color palettes (including **Rainbow** with one-click color reset), set per-map **Appearance** (`Auto`, `Light`, or `Dark`) independent of your system theme, and pick custom Canvas and Outline colors.

## Rich Node Styling & 12 Shapes

Select any node (or multi-select with `Shift+Drag` marquee / `Cmd/Ctrl+Click`) and open **View Options > Node Style** to customize individual branches.

![Pure Node Style Inspector](assets/node-style-inspector.png)

- **12 node shapes:** Rounded, Pill, Rectangle, Oval, Circle, Line (underline), Star, Cloud, Diamond, Hexagon, Honeycomb, and Octagon—with edge-anchored connectors that cleanly meet every shape.
- **Fill, contrast & highlights:** Choose **Branch Color**, 3-way **Fill** (`None`, `Soft`, or `Solid`) with automatic WCAG text contrast plus manual **Text Color** override, **Branch Line** style (`Tapered`, `Uniform`, or `Dashed`), **Border** toggle, and **Halo Ring** emphasis for key nodes.
- **Tasks, branch labels, visual tags & notes:** Toggle any node between plain text and a `- [ ]` task, add **Branch Labels** (such as `Yes`, `No`, or `Next` for Flowchart and diagram edges), attach comma-separated **Visual Tags** (such as `Idea` or `Priority`), or add paragraph **Node Notes** beneath headings without cluttering the map.

## Desktop-Only Pure Node AI (BYO API Key)

Configure your own API key in **Settings > Pure Node > AI Power Features** (**Google Gemini**, **OpenAI**, or **Anthropic**, with live model discovery). AI controls stay hidden on mobile.

![Pure Node AI Modal](assets/pure-node-ai.png)

- **Full-note & branch awareness:** Launch **Pure Node AI** from the top-right sparkles button (or right-click any node) to brainstorm child branches, break down goals into tasks, summarize sections, or reorganize your map with full document context.
- **Unified Pure AI modal & editable Skills:** Switch models on the fly and customize built-in or custom **AI Skills** (rename, edit prompts, add new skills, or reset defaults) directly inside the modal.

## Works Standalone or with the Pure Plugin Suite

All **Pure** plugins are built on plain Markdown and work completely standalone—or connect automatically when installed together in the same vault:

- **Pure Node + Pure Tasks:** Give any task a visual workspace. When **Pure Tasks** is installed, a one-click button in the header lets you jump directly between Pure Tasks and Pure Node to visually brainstorm, map dependencies, or break a complex task into subtasks—while every task stays in its original folder.
- **Pure Node + Any Vault Note (and Pure EPUB):** Open any book note, research note, meeting note, or project outline in Pure Node to visualize its structure without moving the file out of its folder.

## Keyboard Shortcuts

- `Tab`: Add child node
- `Enter`: Add sibling node
- `Space` / `F2`: Edit selected node
- `Arrow keys`: Navigate between nodes
- `Delete` / `Backspace`: Delete selected node
- `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z`: Undo / Redo
- `F`: Toggle Focus Mode
- `Cmd/Ctrl + .`: Collapse / expand branch
- `0`: Zoom to Fit

## Feedback & Issues

Have an idea or found a bug? Open an issue in this repository's **Issues** tab with details (and a screenshot or sample Markdown outline if relevant).

---

**More from the Pure suite:** Pair Pure Node with [**Pure Tasks**](https://github.com/SteveSorensen/obsidian-pure-tasks) (plain-text YAML task manager with Kanban boards, Pomodoro timer, and shopping lists) and [**Pure EPUB**](https://github.com/SteveSorensen/obsidian-pure-epub) (distraction-free EPUB reader with reading goals).
All three plugins work standalone in any Obsidian vault and connect automatically when installed together.

**Search keywords:** Obsidian mind map, mind mapping, MindNode alternative, XMind, FreeMind, visual outliner, brainstorming, concept map, radial diagram, tree diagram, timeline, org chart, visual thinking, Markdown mind map, canvas outline.

# Pure Node

Pure Node is a visual mind mapping, brainstorming, and outlining plugin for Obsidian—inspired by MindNode, XMind, and FreeMind—built directly on clean, portable Markdown files. Every mind map is a standard Markdown note—headings, bullets, numbered lists, `- [ ]` tasks, `[[wikilinks]]`, and paragraph notes—paired with a live visual canvas supporting **44+ node shapes across 5 shape families**, **Lucide icons and emojis**, **12 automatic layouts** across Mind Maps and Diagrams, tapered organic branches, freeform drag-and-reparent, a live **Outline** sidebar with progress rings, a **Markdown Standardizer**, and optional desktop-only AI tools with editable skills. Pure Node works completely standalone on any note in your vault and integrates seamlessly with **Pure Tasks** and **Pure EPUB**.

[![Buy me a coffee](assets/buy-me-a-coffee.svg)](https://buymeacoffee.com/stevesorensen)

![Pure Node Visual Mind Map](assets/mind-map-view.png)

## Quick Navigation

- [Installation](#installation)
- [Visual Mind Mapping on Plain Markdown](#visual-mind-mapping-on-plain-markdown)
- [Live Outline Sidebar & Progress Rings](#live-outline-sidebar--progress-rings)
- [Layouts, Themes & Map Inspector](#layouts-themes--map-inspector)
- [Rich Node Styling, 5 Shape Families & Icons/Emojis](#rich-node-styling-5-shape-families--iconsemojis)
- [Markdown Standardizer & Auto-Outline](#markdown-standardizer--auto-outline)
- [Desktop-Only Pure Node AI (BYO API Key)](#desktop-only-pure-node-ai-byo-api-key)
- [Works Standalone or with the Pure Plugin Suite](#works-standalone-or-with-the-pure-plugin-suite)
- [Command Palette Reference](#command-palette-reference)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Settings Reference](#settings-reference)
- [Feedback & Issues](#feedback--issues)

## Installation

1. Open Obsidian and go to **Settings → Community plugins** (enable Community plugins if needed).
2. Click **Browse**, search for **Pure Node**, and click **Install**.
3. Click **Enable**, then open any Markdown note and click the mind-map icon in the note header (or run **Pure Node: Toggle Mind Map / Markdown view** from the Command Palette).

> **Manual install:** Copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/pure-node/`, then reload Obsidian and enable **Pure Node**.

## Visual Mind Mapping on Plain Markdown

Pure Node never locks your ideas inside a proprietary file format. Your outline stays 100% readable Markdown—compatible with Obsidian Search, Backlinks, Graph View, Properties, and Dataview—while visual styling (shapes, icons, fills, manual drag positions, layout, theme, and cross-connections) is stored cleanly in a hidden `%% pure-node-data %%` Obsidian comment block.

- **Pattern-aware outline editing:** Adding new nodes automatically matches your note's existing Markdown structure (headings, bullets, numbered lists, or `- [ ]` tasks), and renaming the primary root node renames the underlying `.md` file.
- **Interactive tasks & folding:** Check off `- [ ]` tasks directly on the canvas, fold any branch with live hidden-child count badges, track branch completion with progress rings, and hide completed tasks (plus branches whose tasks are all complete) with one toggle.
- **Freeform dragging & dwell-to-reparent:** Drag any node into open space to override auto-layout, drag and hold briefly over another node to re-parent it (works with multi-selected nodes too), or detach branches into independent floating roots.
- **Zero-friction switching:** Auto-opens notes with `pure-node: true` or files inside your configured Mind Maps folder, and lets you switch any note in your vault between Markdown, Mind Map, and Pure Tasks in one click.

## Live Outline Sidebar & Progress Rings

Click the outline toggle in the **Map & Node Menu** (or enable **Show Outline panel by default** in settings) to open the resizable **Outline** sidebar synced live with your mind map.

![Pure Node Live Outline Sidebar with progress rings, collapsed branch counts, and icon-styled nodes](assets/outline-view.png)

- **Side-by-side editing & reordering:** Expand/collapse branches, view live task completion progress rings and hidden child counts, toggle task checkboxes, click `[[wikilinks]]` directly to navigate, and reorder or indent/outdent nodes with inline `↑ ↓ ← →` controls.
- **Customizable contrast:** Pick any custom **Outline Color** (light or dark) with automatic high-contrast text and controls, drag the sidebar border to resize (double-click to reset), and toggle optional **Outline indentation guides**.

## Layouts, Themes & Map Inspector

Open the **Map & Node Menu** (`☰`) from the top-right corner of the canvas to customize the structure and appearance of your entire map.

![Pure Node Map Inspector showing layouts, depth, zoom, themes, fonts, appearance, quick actions, and display toggles](assets/map-inspector.png)

- **12 automatic layouts:** Switch instantly via the visual **Layout** dropdown between 6 **Mind Maps** (**Map**, **Right**, **Left**, **Radial**, **Brace**, **Logic**) and 6 **Diagrams** (**Tree**, **Org Chart**, **Flowchart** with orthogonal arrows and loop routing, **Timeline**, **Fishbone**, and **Columns**), with a one-click **Tidy** button that cleanly spaces nodes.
- **Depth, focus & immersive controls:** Limit visible heading/outline depth (`1`–`6` or `All`), isolate the active branch with **Focus Mode**, dim UI chrome with **Zen Mode**, hide workspace chrome with **Immersive Focus Mode**, or toggle **Dots**, **Counts**, **Guides**, and **Hide Done**.
- **Themes, Fonts & per-map Appearance:** Choose from built-in color palettes, pick a map font, set per-map **Appearance** (`Auto`, `Light`, or `Dark`) independent of your system theme, customize **Canvas Color** and **Outline Color**, and adjust map-wide **Shadow** (`Off`, `Soft`, `Raised`) and **Border** (`Thin`, `Normal`, `Bold`).

## Rich Node Styling, 5 Shape Families & Icons/Emojis

Select any node (or multi-select with `Shift+Drag` marquee / `Cmd/Ctrl+Click`) and switch to **Node Style** in the inspector to customize individual branches.

![Pure Node Style Inspector showing the 5 shape families, Icon/Emoji picker, fill controls, and branch styling](assets/node-style-inspector.png)

- **44+ node shapes across 5 families:**
  - **Basic (12):** Rounded, Pill, Rectangle, Oval, Circle, Line, Dashed Line, Cloud, Diamond, Hexagon, Honeycomb, Octagon.
  - **Geometric (8):** Triangle, Right Triangle, Pentagon, Parallelogram, Arrow Right, Double Arrow, Oval Callout, Rectangular Callout.
  - **Sun & Stars (8):** Classic Sun, Wavy Sun, Sunburst, Eclipse, Scallop, Ticks, Star, Star Badge.
  - **Space (8):** Moon & Clouds, Orbit, Alien, Planet, Solar, Rocket, Saucer, UFO.
  - **Signs (8):** Stop, Yield, Warning, Interstate, Route, Signpost, Banner, Crossroad.
- **Lucide Icons & Searchable Emoji Catalog:** Add any Obsidian Lucide icon or emoji to a node via the **Icon / Emoji** picker — including clean icon-only focal nodes.
- **Fill, contrast & highlights:** Choose **Branch Color**, 3-way **Fill** (`None`, `Soft`, or `Solid`) with automatic WCAG text contrast plus manual **Text Color** override, **Branch Line** style (`Tapered`, `Uniform`, or `Dashed`), **Border** thickness (`Off`, `Thin`, `Normal`, `Bold`), **Halo Ring** emphasis, and **Progress Indicator**.
- **Branch labels, visual tags & notes:** Toggle any node between plain text and a `- [ ]` task, add **Branch Labels** (such as `Yes`, `No`, or `Next` for Flowchart and diagram edges), attach comma-separated **Visual Tags** (such as `Idea` or `Priority`), or add paragraph **Node Notes** beneath headings without cluttering the map.

## Markdown Standardizer & Auto-Outline

Keep your mind map notes clean and consistent across your entire vault:

- **Standardize current mind map / folder:** Run **Pure Node: Standardize current mind map** or **Pure Node: Standardize all mind maps in folder** to normalize Markdown outline structure automatically.
- **Smart Title Case & Acronym Preservation:** Optionally apply Title Case to node text while preserving custom words and acronyms configured in settings.
- **Auto Outline:** Automatically structure unformatted notes into clean hierarchical outlines.

## Desktop-Only Pure Node AI (BYO API Key)

Configure your own API key in **Settings → Pure Node → AI Power Features** (**Google Gemini**, **OpenAI**, or **Anthropic**, with live model discovery and a **Test connection** button). AI controls stay hidden on mobile.

![Pure Node AI Modal](assets/pure-node-ai.png)

- **Kickstart & branch brainstorming:** Run **Pure Node: Kickstart Mind Map with AI** to generate a full starter mind map from a topic, or launch **Pure Node AI** from the inspector/context menu to brainstorm child branches, break down goals into tasks, summarize sections, or reorganize your map with full document context.
- **Unified Pure AI modal & editable Skills:** Switch models on the fly and customize built-in or custom **AI Skills** (rename, edit prompts, add new skills, or reset defaults) directly inside the modal.

## Works Standalone or with the Pure Plugin Suite

All **Pure** plugins are built on plain Markdown and work completely standalone—or connect automatically when installed together in the same vault:

- **Pure Node + Pure Tasks:** Give any task a visual workspace. When **Pure Tasks** is installed, a one-click button in the header lets you jump directly between Pure Tasks and Pure Node to visually brainstorm, map dependencies, or break a complex task into subtasks—while every task stays in its original folder.
- **Pure Node + Pure EPUB (and Any Vault Note):** Open any book note, AI-generated chapter outline from Pure EPUB, research note, or project outline in Pure Node to visualize its structure without moving the file out of its folder.

## Command Palette Reference

| Command | Description |
| :--- | :--- |
| **Pure Node: Toggle Mind Map / Markdown view** | Switches the active note between Pure Node canvas and standard Markdown |
| **Pure Node: Create new Mind Map** | Creates a new mind map note in your configured Mind Maps folder |
| **Pure Node: Kickstart Mind Map with AI** | Generates a new mind map from a prompt using your configured AI provider |
| **Pure Node: Enable mind map on current note** | Enables Pure Node frontmatter/data on the active Markdown note |
| **Pure Node: Toggle immersive focus mode** | Hides or restores surrounding Obsidian workspace chrome |
| **Pure Node: Standardize current mind map** | Standardizes outline formatting and Title Case on the current mind map |
| **Pure Node: Standardize all mind maps in folder** | Batch-standardizes every mind map in your Mind Maps folder |

## Keyboard Shortcuts

| Action | Shortcut |
| :--- | :--- |
| Add child node | `Tab` |
| Add sibling node | `Enter` |
| Edit selected node | `Space` / `F2` |
| Navigate between nodes | `Arrow keys` |
| Delete selected node | `Delete` / `Backspace` |
| Undo / Redo | `Cmd/Ctrl + Z` / `Cmd/Ctrl + Shift + Z` |
| Toggle Focus Mode | `F` |
| Collapse / expand branch | `Cmd/Ctrl + .` |
| Zoom to Fit | `0` |

## Settings Reference

| Category | Key Settings |
| :--- | :--- |
| **Files & Auto-Open** | `Auto-open notes with Pure Node data`, `Mind Maps folder` |
| **Canvas Defaults** | `Default layout`, `Default theme`, `Default font`, `Default node shape`, `Default branch line style`, `Default node shadow`, `Default border thickness`, `Show background alignment dots`, `Show collapsed branch counts` |
| **Outline & Tasks** | `Show Outline panel by default`, `Default Outline color`, `Show Outline indentation guides`, `Hide completed tasks by default` |
| **Standardizer** | `Auto-standardize outside Mind Maps folder`, `Title Case node text`, `Auto Outline`, `Preserved words & acronyms` |
| **AI Power Features (Desktop-Only)** | `AI Provider` (Gemini / OpenAI / Anthropic), `API Key`, `Model`, `Test connection` |

## Feedback & Issues

Have an idea or found a bug? Open an issue in this repository's **Issues** tab with details (and a screenshot or sample Markdown outline if relevant).

---

**More from the Pure suite:** Pair Pure Node with [**Pure Tasks**](https://github.com/SteveSorensen/obsidian-pure-tasks) (plain-text YAML task manager with Kanban boards, Pomodoro timer, and shopping lists) and [**Pure EPUB**](https://github.com/SteveSorensen/obsidian-pure-epub) (distraction-free EPUB reader with reading goals).
All three plugins work standalone in any Obsidian vault and connect automatically when installed together.

**Search keywords:** Obsidian mind map, mind mapping, MindNode alternative, XMind, FreeMind, visual outliner, brainstorming, concept map, radial diagram, tree diagram, timeline, org chart, visual thinking, Markdown mind map, canvas outline.

# Pure Node

A MindNode-inspired visual mind mapping plugin for Obsidian built on clean, portable Markdown files.

[![Buy me a coffee](assets/buy-me-a-coffee.svg)](https://buymeacoffee.com/stevesorensen)

## Features

- **Hybrid Markdown Format**: Keeps your notes 100% readable Markdown (YAML frontmatter, headings, bullets, `- [ ]` tasks, `[[wikilinks]]`, and paragraph notes) while storing visual overrides (shapes, colors, manual drag offsets, layout, theme, and cross-connections) in a hidden `%% pure-node-data %%` Obsidian comment block.
- **Zero-Friction Workflow**: Auto-opens notes with `pure-node: true` or files inside your configured Mind Maps folder, and adds a one-click header switch button to view any Markdown note as a mind map.
- **Freeform Dragging & Re-parenting**: Drag any node into open space to override auto-layout, drag near another node to re-parent with a live drop preview, or `Shift+Drag` to detach into an independent floating root.
- **MindNode Visual Polish**:
  - 8 node shapes: Rounded, Pill, Rectangle, Line (underline), Oval, Cloud, Hexagon, Octagon.
  - Tapered organic Bézier branches (plus Uniform and Dashed styles).
  - 5 layouts: Balanced Mind Map, Right Tree, Left Tree, Vertical, Radial.
  - 6 dynamic themes adapting automatically to Obsidian light/dark mode.
  - Cross-node connections with optional labels, branch folding with hidden-child counts, Focus Mode, Style Inspector sidebar, and live Outline View.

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

## Development

```bash
npm install
npm run build
npm run deploy
```

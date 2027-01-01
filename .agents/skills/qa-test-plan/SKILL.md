---
name: qa-test-plan
description: Run a comprehensive live Obsidian UI QA test pass for Pure Node inside the Sandbox vault, verifying all layouts, shapes, colors, drag/reparent interactions, outline sidebar, AI skills, dark/light contrast, and reload persistence.
---

# Pure Node — Live UI QA Test Plan

Use this skill whenever asked to QA, smoke-test, or verify **Pure Node** before a release or after significant UI/feature changes.

## Non-Negotiable Rules

1. **Test ONLY in `/Users/Steve/GitHub/Sandbox`** — never run automated QA mutations against `/Users/Steve/GitHub/Phoenix`.
2. **Build & deploy fresh first:**
   ```bash
   cd /Users/Steve/GitHub/PureNode && npx tsc --noEmit --skipLibCheck --noUnusedLocals && npm run build && cp main.js manifest.json styles.css /Users/Steve/GitHub/Sandbox/.obsidian/plugins/pure-node/
   ```
   Then reload Obsidian (or disable/re-enable `pure-node`) so the live test runs the exact built bundle.
3. **Zero Console Errors:** Monitor Obsidian's DevTools console throughout the run; any uncaught exception or rejected promise is a failure.
4. **Always Clean Up:** Restore any test mind map back to its original layout/appearance/content, remove temporary QA files/nodes, and reset temporary settings before finishing.

## Automated Static & Obsidian Scanner Checks (Run First)

```bash
cd /Users/Steve/GitHub/PureNode \
  && npx tsc --noEmit --skipLibCheck --noUnusedLocals \
  && npm run build \
  && ./node_modules/.bin/esbuild styles.css --log-level=warning >/dev/null \
  && ! rg -n "!important|transition: all|:has\(|text-decoration-(color|thickness|style)" styles.css \
  && node -e 'const fs=require("fs");const lines=fs.readFileSync("styles.css","utf8").split("\n");const stack=[];let c=false;for(let i=0;i<lines.length;i++){let l=lines[i];if(c){const e=l.indexOf("*/");if(e!==-1){l=l.slice(e+2);c=false;}else continue;}l=l.replace(/\/\*[\s\S]*?\*\//g,"");const s=l.indexOf("/*");if(s!==-1){l=l.slice(0,s);c=true;}for(const ch of l){if(ch==="{")stack.push(new Set());else if(ch==="}")stack.pop();}const cur=stack[stack.length-1];if(cur&&!l.includes("{")&&!l.includes("}")){const m=l.match(/^\s*([a-zA-Z-]+)\s*:/);if(m){const p=m[1].toLowerCase();if(cur.has(p)){console.error(`styles.css:${i+1} duplicate ${p}`);process.exit(1);}cur.add(p);}}}' \
  && ! rg -n "innerHTML|outerHTML|document\.createElement\(|document\.createDocumentFragment\(|activeLeaf" src/ \
  && ! rg -n 'createEl\(["'\''](div|span)["'\'']' src/ \
  && ! rg -n "instanceof HTML(Input|TextArea|Select)Element" src/ \
  && ! rg -P -n "(?<!\.)\brequestAnimationFrame\(" src/ \
  && ! rg -n "\.style\.[a-zA-Z]+\s*=\s*(\"|'|true|false)" src/ \
  && ! rg -n '(\\x[01][0-9a-fA-F]|\\u00[01][0-9a-fA-F]|\\u\{0?[01][0-9a-fA-F]\})' src/ \
  && ! rg -n '^\s*display\(\)\s*:\s*void|\bthis\.display\(\)' src/ \
  && ! rg -P -n '^\s*(?!await\s+|void\s+|return\s+)[a-zA-Z0-9_.]*workspace\.revealLeaf\(' src/ \
  && ! rg -n "\.\./" package-lock.json \
  && node -e 'const m=require("./manifest.json"); const [maj,min]=m.minAppVersion.split(".").map(Number); if(m.description.length>250 || /obsidian/i.test(m.description) || maj<1 || (maj===1 && min<13)) process.exit(1);'
```

*(Whenever Obsidian's community scanner or review bot flags a new warning/error, add a matching automated check here and in `AGENTS.md` across `PureTasks`, `PureNode`, and `PureEPUB`. For shared design tokens/components or `src/aiKit/` fixes, edit in `/Users/Steve/GitHub/StyleGuide` — including `StyleGuide/kits/ai/` — and sync via `scripts/sync.mjs` or `scripts/sync-ai-kit.mjs`.)*

---

## Test Matrix

### 1. Layouts & Collision / Spacing Check
- Open a multi-level map in `Sandbox` and switch through all **6 layouts** in **View Options → Map**:
  - **Map**, **Right**, **Left**, **Tree**, **Radial**, **Timeline**.
- Verify **zero node overlap** in dense layouts (especially **Radial** and **Timeline**) and verify **Tidy** resets manual drags/sizes cleanly and respects **Halo Ring** outer padding.
- Verify **Depth** (`1 | 2 | … | All`), per-branch **Expand / Collapse Branch**, **Branch Counts** toggle, and **Hide Completed Tasks** toggle (confirming a parent branch whose children are all checked tasks hides too).

### 2. Shapes, Connectors & Visual Styles
- Open **View Options → Node Style** and verify the **4 × 3 (12-shape)** grid (`Rounded`, `Pill`, `Rectangle`, `Oval` / `Circle`, `Line`, `Star`, `Cloud` / `Diamond`, `Hexagon`, `Honeycomb`, `Octagon`):
  - Verify no preview SVG clips its tile (especially `Oval` and `Cloud`).
  - Apply `Star`, `Circle`, `Diamond`, and `Honeycomb` on canvas nodes: verify branch connectors touch the exact shape edge with **zero gap** and sibling curves do not cross.
  - Verify `Star` text sits optically centered near the flat arms.
- Test **Fill (`None | Soft | Solid`)**, **Branch Color**, **Text Color**, **Border** toggle, **Halo Ring** toggle, and **Raised Shadow** toggle:
  - Verify dark fills automatically flip text to white and task checkboxes to a crisp black ring with white interior.
  - Verify `None` cleanly unfills single and multi-selected nodes, restoring gray checkboxes.
  - Verify **Reset Colors** next to **Theme** clears manual color overrides while preserving `Soft`/`Solid` fill modes, shapes, and halos.

### 3. Editing, Keyboard Flow, Dragging & Reparenting
- **Keyboard & Undo/Redo:** Create a child (`Tab`), sibling (`Enter`), toggle its task checkbox (verifying `- [x]` syncs to Markdown), delete (`Escape` → `BackSpace`), and test **Undo / Redo** (`Cmd+Z` / `Cmd+Shift+Z` or popover buttons).
- **Inline Edit (Dark & Light nodes):** Double-click a dark root node and a light child node — verify blinking cursor and text selection are clearly legible on both.
- **Root Rename → File Rename:** Rename the primary root node on a temporary test map and verify the underlying `.md` file renames cleanly (floating roots must *not* rename the file).
- **Drag-Over-and-Hold Reparenting:** Drag a child node over another node, hold ~`260ms` until the accent lock ring + dashed connector appear, release, and verify reparenting succeeds.
- **Multi-Select Drag & Reparent:** Shift+Drag marquee (or Shift+Click) 2+ nodes, drag one, and verify all selected nodes move and reparent together.
- **Outline Drag-and-Drop:** Drag an outline item before/after/inside another item and verify the canvas hierarchy updates immediately.

### 4. Outline Sidebar & Top-Right Bar
- Verify the bottom HUD is absent and the top-right bar has the 5 clean icons (**Add**, **Zoom to Fit**, **Box Select**, **View Options**, **AI**), with **Zoom (`− | % | +`)** inside **View Options → Map**.
- Drag the **Outline** sidebar's right seam to resize (double-click to reset).
- Verify `[[wikilinks]]` render cleanly without brackets in the Outline and open the linked file on click.
- Test **Outline Color** (dark color in Light Mode, light color in Dark Mode) and **Outline Lines** toggle.

### 5. Dark Mode, Appearance Override & Reload Persistence
- Toggle macOS/Obsidian **Light ↔ Dark Mode** while a map is open → verify the canvas switches immediately without changing tabs.
- Test **Appearance (`Auto | Light | Dark`)** per-map override → verify top-right toolbar icons, branch count badges (`1`, `3`), and unfilled checkboxes stay crisp in both modes.
- Open **Pure Node AI**, verify `[[wikilinks]]` render cleanly in the context header, test **Edit Skills** (rename/add), reload Obsidian, and verify `outlineColor`, `outlineWidth`, `showOutlineGuides`, and `aiSkills` all persist across restart.

### 6. Cleanup
- Restore the test map and remove any temporary QA files/skills, then report a concise **Pass / Fail / Fixed** summary.

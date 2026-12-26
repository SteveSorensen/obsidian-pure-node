import { App, Modal, getIconIds, setIcon } from "obsidian";

const COLOR_SWATCHES = [
  { name: "Charcoal", hex: "#808080" },
  { name: "Berry Red", hex: "#d1453b" },
  { name: "Orange", hex: "#eb8909" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Green", hex: "#299438" },
  { name: "Teal", hex: "#158fad" },
  { name: "Blue", hex: "#246fe0" },
  { name: "Indigo", hex: "#5856d6" },
  { name: "Purple", hex: "#af38eb" },
  { name: "Pink", hex: "#e05194" }
];

const FEATURED_ICONS = [
  "lightbulb", "calendar", "home", "rocket", "target", "star", "heart", "briefcase",
  "wrench", "hammer", "shopping-cart", "check-circle-2", "list-todo", "bookmark",
  "flag", "flame", "sparkles", "sun", "moon", "car", "plane", "tent", "compass",
  "dumbbell", "activity", "apple", "utensils", "coffee", "book-open", "pen-line",
  "code-2", "terminal", "cpu", "gamepad-2", "music", "camera", "image",
  "dollar-sign", "piggy-bank", "credit-card", "receipt", "shield", "lock",
  "trophy", "gift", "dog", "trees", "leaf", "hash", "folder"
];

/** Curated searchable Unicode emojis (rendered natively by macOS / iPadOS / Windows). */
const EMOJI_ENTRIES: Array<[string, string]> = [
  // Ideas & Planning
  ["💡", "lightbulb idea bright"],
  ["🧠", "brain think mind"],
  ["✨", "sparkles magic ai"],
  ["🚀", "rocket launch fast"],
  ["🎯", "target goal bullseye"],
  ["📅", "calendar date schedule plan"],
  ["🗓️", "calendar schedule spiral"],
  ["📋", "clipboard list checklist"],
  ["✅", "check done complete task"],
  ["☑️", "checkbox task done"],
  ["📌", "pin pushpin note"],
  ["📍", "location pin map"],
  ["🚩", "flag milestone alert"],
  ["🏁", "finish checkered flag goal"],
  ["⏰", "alarm clock time"],
  ["⏱️", "stopwatch timer"],
  ["⏳", "hourglass wait time"],
  ["🔔", "bell notification reminder"],
  ["📝", "memo note write"],
  ["✏️", "pencil edit draw"],
  ["🖊️", "pen write"],
  ["📚", "books study read library"],
  ["📖", "book open read"],
  ["📓", "notebook journal"],
  ["🗂️", "dividers organize folder"],
  ["📁", "folder file"],
  ["🗃️", "card file box archive"],
  ["🔍", "search magnifying glass"],
  ["🧩", "puzzle piece problem"],
  ["🔗", "link chain connect"],
  ["⚡", "lightning zap fast energy"],
  ["🔥", "fire hot flame"],
  ["⭐", "star favorite"],
  ["🌟", "glowing star"],
  ["💎", "gem diamond value"],
  ["🏆", "trophy award win"],
  ["🥇", "medal first gold"],
  ["🎉", "party celebrate"],
  ["🎁", "gift present"],
  ["🏷️", "tag label price"],
  // Work, Business & Finance
  ["💼", "briefcase work business"],
  ["📊", "chart bar analytics data"],
  ["📈", "chart up growth trend"],
  ["📉", "chart down"],
  ["💰", "money bag finance cash"],
  ["💵", "dollar cash money"],
  ["💳", "credit card payment"],
  ["🧾", "receipt invoice"],
  ["🏦", "bank finance"],
  ["🤝", "handshake deal partner"],
  ["📣", "megaphone announce marketing"],
  ["🎤", "microphone present speak"],
  ["🎓", "graduation learn course"],
  ["🏫", "school education"],
  ["🏢", "office building work"],
  ["📬", "mailbox email inbox"],
  ["✉️", "envelope mail letter"],
  ["📞", "phone call contact"],
  ["💬", "speech bubble chat comment"],
  ["🗓️", "schedule planner"],
  // Tech & Tools
  ["💻", "laptop computer code"],
  ["🖥️", "desktop monitor"],
  ["📱", "phone mobile iphone"],
  ["⌚", "watch smartwatch"],
  ["⌨️", "keyboard type"],
  ["🖨️", "printer print"],
  ["📷", "camera photo"],
  ["🎥", "video camera film"],
  ["🎧", "headphones audio music"],
  ["🔌", "plug power"],
  ["🔋", "battery energy"],
  ["⚙️", "gear settings config"],
  ["🔧", "wrench tool fix"],
  ["🔨", "hammer build tool"],
  ["🛠️", "tools build repair"],
  ["🔒", "lock security private"],
  ["🔓", "unlock open"],
  ["🔑", "key access secret"],
  ["🛡️", "shield protect security"],
  ["🤖", "robot ai bot"],
  ["🛰️", "satellite space"],
  ["📡", "antenna signal"],
  ["🌐", "globe web internet"],
  // Travel, Places & Home
  ["🏠", "home house"],
  ["🏡", "house garden home"],
  ["🌍", "earth world globe travel"],
  ["🗺️", "world map travel"],
  ["🧭", "compass navigate direction"],
  ["✈️", "airplane flight travel"],
  ["🚗", "car drive auto"],
  ["🚆", "train transit"],
  ["🚲", "bicycle bike"],
  ["⛵", "sailboat boat"],
  ["🧳", "luggage suitcase travel"],
  ["🎒", "backpack bag hike"],
  ["🏕️", "camping tent outdoors"],
  ["🏔️", "mountain snow peak"],
  ["🏖️", "beach vacation island"],
  ["🏨", "hotel stay"],
  ["⛷️", "skiing snow winter"],
  ["🏃", "running fitness exercise"],
  ["🏋️", "weights gym fitness"],
  ["🧘", "meditate mindfulness yoga"],
  // Nature, Weather & Food
  ["☀️", "sun bright weather"],
  ["🌙", "moon night sleep"],
  ["☁️", "cloud weather"],
  ["🌈", "rainbow color"],
  ["🌱", "seedling grow plant"],
  ["🌿", "herb leaf nature"],
  ["🌳", "tree forest nature"],
  ["🌸", "flower blossom"],
  ["🐾", "paw pet dog cat"],
  ["🐶", "dog pet"],
  ["🐱", "cat pet"],
  ["☕", "coffee cafe drink"],
  ["🍎", "apple fruit health"],
  ["🍽️", "utensils food dinner"],
  ["🛒", "shopping cart grocery"],
  ["🎨", "palette art design"],
  ["🎵", "music note song"],
  ["🎬", "clapper movie film"],
  ["🎮", "game controller play"],
  ["❤️", "heart love"],
  ["🧡", "orange heart"],
  ["💛", "yellow heart"],
  ["💚", "green heart"],
  ["💙", "blue heart"],
  ["💜", "purple heart"],
  // People, Reactions & Status
  ["👍", "thumbs up approve yes"],
  ["👎", "thumbs down no"],
  ["🙌", "hands celebrate"],
  ["👏", "clap applause"],
  ["👀", "eyes look watch review"],
  ["🤔", "thinking wonder question"],
  ["😀", "smile happy grin"],
  ["😎", "cool sunglasses"],
  ["🥳", "party face celebrate"],
  ["⚠️", "warning caution alert"],
  ["❗", "exclamation important"],
  ["❓", "question help"],
  ["🚫", "prohibited block no"],
  ["♻️", "recycle repeat loop"],
  ["🔄", "refresh sync cycle"],
  ["➕", "plus add"],
  ["➖", "minus remove"],
  ["➡️", "arrow right next"],
  ["⬆️", "arrow up"],
  ["⬇️", "arrow down"]
];

function isLikelyEmojiInput(str: string): boolean {
  const trimmed = str.trim();
  if (!trimmed || trimmed.length > 12) return false;
  // Contains non-ASCII characters (emoji / symbols) and no basic ASCII letters/digits
  const hasNonAscii = Array.from(trimmed).some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
  return hasNonAscii && !/[a-zA-Z0-9]/.test(trimmed);
}

export interface NodeIconModalResult {
  type: "lucide" | "emoji";
  value: string;
  /** undefined means Auto (match branch color); only used for Lucide icons */
  color?: string;
}

export class NodeIconModal extends Modal {
  private readonly nodeLabel: string;
  private readonly branchColor: string;
  private mode: "lucide" | "emoji";
  private selectedIcon: string;
  private selectedEmoji: string;
  /** undefined means Auto (match branch color) */
  private selectedColor: string | undefined;
  private allIcons: string[] = [];
  private readonly onConfirm: (result: NodeIconModalResult | null) => void;

  constructor(
    app: App,
    options: {
      nodeLabel: string;
      branchColor: string;
      initialType?: "lucide" | "emoji";
      initialValue?: string;
      initialColor?: string;
      onConfirm: (result: NodeIconModalResult | null) => void;
    }
  ) {
    super(app);
    this.nodeLabel = options.nodeLabel;
    this.branchColor = options.branchColor || "#246fe0";
    this.mode = options.initialType === "emoji" ? "emoji" : "lucide";
    this.selectedIcon =
      options.initialType === "lucide" && options.initialValue
        ? options.initialValue
        : "lightbulb";
    this.selectedEmoji =
      options.initialType === "emoji" && options.initialValue ? options.initialValue : "💡";
    this.selectedColor = options.initialColor;
    this.onConfirm = options.onConfirm;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("pn-icon-modal");

    // Full open-source Lucide icon palette shipped with Obsidian
    const cleanSet = new Set<string>();
    for (const id of getIconIds()) {
      cleanSet.add(id.startsWith("lucide-") ? id.slice(7) : id);
    }
    this.allIcons = Array.from(cleanSet).sort();

    // Header with live preview + Icon / Emoji mode switch
    const head = contentEl.createDiv({ cls: "pn-icon-modal-head" });
    const headLeft = head.createDiv({ cls: "pn-icon-modal-head-left" });
    const previewIcon = headLeft.createSpan({ cls: "pn-icon-preview-box" });

    const cleanLabel = this.nodeLabel.replace(/\*\*/g, "").trim() || "Node";
    const truncated = cleanLabel.length > 22 ? `${cleanLabel.slice(0, 22)}…` : cleanLabel;
    headLeft.createEl("h3", { text: `Customize "${truncated}"`, cls: "pn-icon-modal-title" });

    const modeSeg = head.createDiv({ cls: "pn-icon-mode-seg" });
    const lucideTabBtn = modeSeg.createEl("button", {
      cls: "pn-icon-mode-btn",
      text: "Icon",
      attr: { type: "button" }
    });
    const emojiTabBtn = modeSeg.createEl("button", {
      cls: "pn-icon-mode-btn",
      text: "Emoji",
      attr: { type: "button" }
    });

    const bodyHost = contentEl.createDiv({ cls: "pn-icon-modal-body" });

    const updatePreview = () => {
      previewIcon.empty();
      if (this.mode === "emoji") {
        previewIcon.createSpan({
          cls: "pn-icon-preview-emoji",
          text: this.selectedEmoji.trim() || "💡"
        });
      } else {
        setIcon(previewIcon, this.selectedIcon);
        previewIcon.setCssStyles({ color: this.selectedColor || this.branchColor });
      }
    };

    const renderModeBody = () => {
      bodyHost.empty();
      lucideTabBtn.toggleClass("is-active", this.mode === "lucide");
      emojiTabBtn.toggleClass("is-active", this.mode === "emoji");
      updatePreview();

      if (this.mode === "emoji") {
        const searchInput = bodyHost.createEl("input", {
          cls: "pn-icon-search-input",
          attr: {
            type: "search",
            placeholder: "Search emojis or enter any emoji... (e.g. idea, rocket, calendar)"
          }
        });

        const emojiGrid = bodyHost.createDiv({ cls: "pn-icon-grid" });

        const renderEmojis = (query: string) => {
          emojiGrid.empty();
          const raw = query.trim();
          const q = raw.toLowerCase();

          let list: Array<[string, string]> = EMOJI_ENTRIES;
          if (isLikelyEmojiInput(raw)) {
            this.selectedEmoji = raw;
            updatePreview();
            list = [
              [raw, "custom emoji"],
              ...EMOJI_ENTRIES.filter(([em]) => em !== raw)
            ];
          } else if (q) {
            list = EMOJI_ENTRIES.filter(
              ([em, keywords]) => em.includes(raw) || keywords.includes(q)
            );
          }

          if (list.length === 0) {
            emojiGrid.createDiv({
              cls: "pn-icon-empty",
              text: "No matching emojis — you can also type or paste any emoji directly above."
            });
            return;
          }

          for (const [em, keywords] of list) {
            const cell = emojiGrid.createEl("button", {
              cls: `pn-icon-cell pn-emoji-cell ${this.selectedEmoji === em ? "is-selected" : ""}`,
              text: em,
              attr: { type: "button", title: keywords.split(" ")[0], "aria-label": keywords }
            });
            cell.addEventListener("click", () => {
              this.selectedEmoji = em;
              emojiGrid
                .querySelectorAll(".pn-icon-cell.is-selected")
                .forEach((el) => el.removeClass("is-selected"));
              cell.addClass("is-selected");
              updatePreview();
            });
          }
        };

        searchInput.addEventListener("input", () => renderEmojis(searchInput.value));
        searchInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && this.selectedEmoji.trim()) {
            e.preventDefault();
            this.onConfirm({ type: "emoji", value: this.selectedEmoji.trim() });
            this.close();
          }
        });
        renderEmojis("");
        window.requestAnimationFrame(() => searchInput.focus());
        return;
      }

      // Lucide Icon mode: Color swatch row + Search + Grid
      const swatchRow = bodyHost.createDiv({ cls: "pn-icon-swatch-row" });
      const swatchEls: HTMLElement[] = [];

      const selectSwatchEl = (activeEl: HTMLElement) => {
        swatchEls.forEach((el) => el.removeClass("is-selected"));
        activeEl.addClass("is-selected");
      };

      const autoBtn = swatchRow.createEl("button", {
        cls: `pn-icon-swatch pn-icon-swatch-auto ${!this.selectedColor ? "is-selected" : ""}`,
        attr: {
          type: "button",
          title: "Auto (Match Branch Color)",
          "aria-label": "Auto (Match Branch Color)"
        }
      });
      autoBtn.setCssStyles({ backgroundColor: this.branchColor });
      const autoDot = autoBtn.createSpan({ cls: "pn-icon-swatch-auto-dot" });
      autoDot.setAttr("aria-hidden", "true");
      swatchEls.push(autoBtn);
      autoBtn.addEventListener("click", () => {
        this.selectedColor = undefined;
        selectSwatchEl(autoBtn);
        updatePreview();
      });

      for (const sw of COLOR_SWATCHES) {
        const isMatch =
          Boolean(this.selectedColor) &&
          this.selectedColor?.toLowerCase() === sw.hex.toLowerCase();
        const btn = swatchRow.createEl("button", {
          cls: `pn-icon-swatch ${isMatch ? "is-selected" : ""}`,
          attr: { type: "button", title: sw.name, "aria-label": sw.name }
        });
        btn.setCssStyles({ backgroundColor: sw.hex });
        swatchEls.push(btn);
        btn.addEventListener("click", () => {
          this.selectedColor = sw.hex;
          selectSwatchEl(btn);
          customInput.value = sw.hex;
          updatePreview();
        });
      }

      const isCustomInit =
        Boolean(this.selectedColor) &&
        !COLOR_SWATCHES.some((sw) => sw.hex.toLowerCase() === this.selectedColor?.toLowerCase());
      const customBtn = swatchRow.createEl("label", {
        cls: `pn-icon-swatch pn-icon-swatch-overlay-host ${
          isCustomInit ? "is-selected" : "pn-icon-swatch-custom"
        }`,
        attr: { title: "Custom color…", "aria-label": "Custom color" }
      });
      if (isCustomInit && this.selectedColor) {
        customBtn.setCssStyles({ backgroundColor: this.selectedColor });
      }
      swatchEls.push(customBtn);

      const seedColor =
        this.selectedColor && /^#[0-9a-f]{6}$/i.test(this.selectedColor)
          ? this.selectedColor
          : /^#[0-9a-f]{6}$/i.test(this.branchColor)
            ? this.branchColor
            : "#246fe0";
      const customInput = customBtn.createEl("input", {
        cls: "pn-icon-color-overlay-input",
        attr: { type: "color", value: seedColor, "aria-label": "Custom color" }
      });
      customInput.addEventListener("input", () => {
        this.selectedColor = customInput.value;
        customBtn.removeClass("pn-icon-swatch-custom");
        customBtn.setCssStyles({ backgroundColor: customInput.value });
        selectSwatchEl(customBtn);
        updatePreview();
      });

      const searchInput = bodyHost.createEl("input", {
        cls: "pn-icon-search-input",
        attr: {
          type: "search",
          placeholder: `Search ${this.allIcons.length} Obsidian icons... (e.g. home, wrench, tent)`
        }
      });

      const iconGrid = bodyHost.createDiv({ cls: "pn-icon-grid" });

      const featuredSet = new Set(FEATURED_ICONS.filter((id) => cleanSet.has(id)));
      const orderedAllIcons = [
        ...Array.from(featuredSet),
        ...this.allIcons.filter((id) => !featuredSet.has(id))
      ];

      let currentList: string[] = orderedAllIcons;
      let renderedCount = 0;
      const BATCH_SIZE = 120;

      const appendBatch = () => {
        const end = Math.min(renderedCount + BATCH_SIZE, currentList.length);
        for (let i = renderedCount; i < end; i++) {
          const iconId = currentList[i];
          const cell = iconGrid.createEl("button", {
            cls: `pn-icon-cell ${this.selectedIcon === iconId ? "is-selected" : ""}`,
            attr: { type: "button", title: iconId, "aria-label": iconId }
          });
          setIcon(cell, iconId);
          cell.addEventListener("click", () => {
            this.selectedIcon = iconId;
            iconGrid
              .querySelectorAll(".pn-icon-cell.is-selected")
              .forEach((el) => el.removeClass("is-selected"));
            cell.addClass("is-selected");
            updatePreview();
          });
        }
        renderedCount = end;
      };

      const renderIcons = (query: string) => {
        iconGrid.empty();
        iconGrid.scrollTop = 0;
        const q = query.trim().toLowerCase();
        currentList = q
          ? this.allIcons.filter((id) => id.toLowerCase().includes(q))
          : orderedAllIcons;
        renderedCount = 0;

        if (currentList.length === 0) {
          iconGrid.createDiv({ cls: "pn-icon-empty", text: "No matching icons." });
          return;
        }

        appendBatch();
      };

      iconGrid.addEventListener("scroll", () => {
        if (renderedCount < currentList.length) {
          if (iconGrid.scrollTop + iconGrid.clientHeight >= iconGrid.scrollHeight - 120) {
            appendBatch();
          }
        }
      });

      searchInput.addEventListener("input", () => renderIcons(searchInput.value));
      renderIcons("");
      window.requestAnimationFrame(() => searchInput.focus());
    };

    lucideTabBtn.addEventListener("click", () => {
      if (this.mode !== "lucide") {
        this.mode = "lucide";
        renderModeBody();
      }
    });
    emojiTabBtn.addEventListener("click", () => {
      if (this.mode !== "emoji") {
        this.mode = "emoji";
        renderModeBody();
      }
    });

    renderModeBody();

    // Footer
    const footer = contentEl.createDiv({ cls: "pn-icon-modal-footer" });
    const resetBtn = footer.createEl("button", {
      cls: "pn-icon-btn",
      text: "Reset",
      attr: { type: "button" }
    });
    footer.createDiv({ cls: "pn-icon-flex-1" });
    const cancelBtn = footer.createEl("button", {
      cls: "pn-icon-btn",
      text: "Cancel",
      attr: { type: "button" }
    });
    const saveBtn = footer.createEl("button", {
      cls: "pn-icon-btn pn-icon-btn-primary",
      text: "Save",
      attr: { type: "button" }
    });

    resetBtn.addEventListener("click", () => {
      this.onConfirm(null);
      this.close();
    });
    cancelBtn.addEventListener("click", () => this.close());
    saveBtn.addEventListener("click", () => {
      if (this.mode === "emoji") {
        const em = this.selectedEmoji.trim();
        this.onConfirm(em ? { type: "emoji", value: em } : null);
      } else {
        this.onConfirm({
          type: "lucide",
          value: this.selectedIcon,
          color: this.selectedColor
        });
      }
      this.close();
    });
  }
}

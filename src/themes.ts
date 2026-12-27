import { MapFontId, ThemeId } from "./types";

export interface ThemeVariant {
  canvasBg: string;
  canvasDot: string;
  rootFill: string;
  rootBorder: string;
  rootText: string;
  nodeFill: string;
  nodeText: string;
  connectionColor: string;
  branchPalette: string[];
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  light: ThemeVariant;
  dark: ThemeVariant;
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  classic: {
    id: "classic",
    name: "Primary",
    light: {
      canvasBg: "#fbfbfa",
      canvasDot: "rgba(0, 0, 0, 0.24)",
      rootFill: "#1e293b",
      rootBorder: "#0f172a",
      rootText: "#ffffff",
      nodeFill: "#ffffff",
      nodeText: "#1e293b",
      connectionColor: "#64748b",
      branchPalette: [
        "#2c7d3b",
        "#fbe918",
        "#ea6a12",
        "#d63638",
        "#6b3ecc",
        "#1a4ba8"
      ]
    },
    dark: {
      canvasBg: "#15171c",
      canvasDot: "rgba(255, 255, 255, 0.22)",
      rootFill: "#334155",
      rootBorder: "#64748b",
      rootText: "#f8fafc",
      nodeFill: "#1f242d",
      nodeText: "#e2e8f0",
      connectionColor: "#94a3b8",
      branchPalette: [
        "#44b25a",
        "#fbe918",
        "#fb8c2e",
        "#f05658",
        "#9a72f2",
        "#4a88f5"
      ]
    }
  },
  nordic: {
    id: "nordic",
    name: "Nordic Slate",
    light: {
      canvasBg: "#f5f7fa",
      canvasDot: "rgba(30, 41, 59, 0.24)",
      rootFill: "#2e3440",
      rootBorder: "#2e3440",
      rootText: "#eceff4",
      nodeFill: "#ffffff",
      nodeText: "#2e3440",
      connectionColor: "#4c566a",
      branchPalette: [
        "#5e81ac",
        "#81a1c1",
        "#8fbcbb",
        "#a3be8c",
        "#d08770",
        "#b48ead",
        "#bf616a"
      ]
    },
    dark: {
      canvasBg: "#1c2026",
      canvasDot: "rgba(236, 239, 244, 0.20)",
      rootFill: "#3b4252",
      rootBorder: "#88c0d0",
      rootText: "#eceff4",
      nodeFill: "#262b35",
      nodeText: "#e5e9f0",
      connectionColor: "#81a1c1",
      branchPalette: [
        "#88c0d0",
        "#81a1c1",
        "#8fbcbb",
        "#a3be8c",
        "#ebcb8b",
        "#d08770",
        "#b48ead"
      ]
    }
  },
  "warm-earth": {
    id: "warm-earth",
    name: "Earth",
    light: {
      canvasBg: "#faf6f0",
      canvasDot: "rgba(92, 64, 51, 0.25)",
      rootFill: "#4a3728",
      rootBorder: "#3b2a1e",
      rootText: "#fdf8f2",
      nodeFill: "#fffdf9",
      nodeText: "#3d2c1e",
      connectionColor: "#8c6d53",
      branchPalette: [
        "#c85a32",
        "#d98a36",
        "#6b8e4e",
        "#3d7a74",
        "#9c5268",
        "#a87544",
        "#5c6f82"
      ]
    },
    dark: {
      canvasBg: "#1b1714",
      canvasDot: "rgba(250, 240, 230, 0.22)",
      rootFill: "#4a382b",
      rootBorder: "#d99b66",
      rootText: "#fdf6ee",
      nodeFill: "#26201b",
      nodeText: "#f0e6dc",
      connectionColor: "#b89b82",
      branchPalette: [
        "#e07a52",
        "#eba757",
        "#8cb369",
        "#5ca49d",
        "#c4748c",
        "#c99763",
        "#8197ad"
      ]
    }
  },
  ocean: {
    id: "ocean",
    name: "Ocean",
    light: {
      canvasBg: "#f2f8fb",
      canvasDot: "rgba(14, 116, 144, 0.25)",
      rootFill: "#0f4c5c",
      rootBorder: "#0b3945",
      rootText: "#ffffff",
      nodeFill: "#ffffff",
      nodeText: "#0f2c36",
      connectionColor: "#3a7ca5",
      branchPalette: [
        "#0284c7",
        "#0d9488",
        "#2563eb",
        "#0891b2",
        "#4f46e5",
        "#059669",
        "#0369a1"
      ]
    },
    dark: {
      canvasBg: "#0f1923",
      canvasDot: "rgba(125, 211, 252, 0.22)",
      rootFill: "#164e63",
      rootBorder: "#38bdf8",
      rootText: "#f0f9ff",
      nodeFill: "#172636",
      nodeText: "#e0f2fe",
      connectionColor: "#7dd3fc",
      branchPalette: [
        "#38bdf8",
        "#2dd4bf",
        "#60a5fa",
        "#22d3ee",
        "#818cf8",
        "#34d399",
        "#7dd3fc"
      ]
    }
  },
  monochrome: {
    id: "monochrome",
    name: "Monochrome Ink",
    light: {
      canvasBg: "#ffffff",
      canvasDot: "rgba(0, 0, 0, 0.24)",
      rootFill: "#111111",
      rootBorder: "#111111",
      rootText: "#ffffff",
      nodeFill: "#ffffff",
      nodeText: "#18181b",
      connectionColor: "#71717a",
      branchPalette: [
        "#27272a",
        "#3f3f46",
        "#52525b",
        "#3f3f46",
        "#27272a",
        "#52525b"
      ]
    },
    dark: {
      canvasBg: "#121214",
      canvasDot: "rgba(255, 255, 255, 0.22)",
      rootFill: "#f4f4f5",
      rootBorder: "#ffffff",
      rootText: "#111111",
      nodeFill: "#1e1e22",
      nodeText: "#f4f4f5",
      connectionColor: "#a1a1aa",
      branchPalette: [
        "#d4d4d8",
        "#a1a1aa",
        "#e4e4e7",
        "#a1a1aa",
        "#d4d4d8",
        "#e4e4e7"
      ]
    }
  }
};

export function getThemeVariant(themeId: ThemeId, isDark: boolean): ThemeVariant {
  const def = THEMES[themeId] ?? THEMES.classic;
  return isDark ? def.dark : def.light;
}

export const SWATCH_COLORS: string[] = [
  "#e05a47",
  "#e8913a",
  "#eab308",
  "#3da35d",
  "#1b9aaa",
  "#2b8cbe",
  "#6366f1",
  "#8b5cf6",
  "#d64f8a",
  "#64748b",
  "#1e293b",
  "#ffffff"
];

export const CANVAS_BG_SWATCHES: string[] = [
  "#ffffff",
  "#fbfbfa",
  "#faf6f0",
  "#f4f7f5",
  "#f2f6fb",
  "#f8f4fa",
  "#1e2026",
  "#15171c",
  "#0f172a",
  "#000000"
];

export interface MapFontDefinition {
  id: MapFontId;
  label: string;
  stack: string | null;
}

export const MAP_FONTS: MapFontDefinition[] = [
  {
    id: "default",
    label: "Default",
    stack: null
  },
  {
    id: "rounded",
    label: "Rounded",
    stack: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, sans-serif'
  },
  {
    id: "serif",
    label: "Editorial Serif",
    stack: '"New York", "Iowan Old Style", Georgia, "Times New Roman", serif'
  },
  {
    id: "geometric",
    label: "Geometric",
    stack: '"Avenir Next", Avenir, Futura, "Century Gothic", sans-serif'
  },
  {
    id: "chalk",
    label: "Chalkboard",
    stack: '"Chalkboard SE", "Marker Felt", "Comic Neue", "Bradley Hand", cursive'
  },
  {
    id: "mono",
    label: "Mono",
    stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
  }
];

export function resolveMapFontStack(fontId?: MapFontId): string | null {
  if (!fontId || fontId === "default") return null;
  return MAP_FONTS.find((f) => f.id === fontId)?.stack ?? null;
}

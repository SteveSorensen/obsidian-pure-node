import { Platform, requestUrl } from "obsidian";
import { AiProvider, DEFAULT_AI_MODELS, MindNode, PureNodeSettings } from "./types";

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiNodeDraft {
  text: string;
  note?: string;
  isTask?: boolean;
  children?: AiNodeDraft[];
}

export function isDesktopAiAvailable(): boolean {
  return Platform.isDesktopApp && !Platform.isMobile;
}

export function isAiEnabled(settings: PureNodeSettings): boolean {
  return isDesktopAiAvailable() && Boolean(settings.aiApiKey && settings.aiApiKey.trim().length > 0);
}

function getEffectiveModel(settings: PureNodeSettings): string {
  const provider: AiProvider = settings.aiProvider || "gemini";
  return (settings.aiModel || "").trim() || DEFAULT_AI_MODELS[provider];
}

function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export async function callAiJson<T>(
  settings: PureNodeSettings,
  systemPrompt: string,
  userPrompt: string
): Promise<T> {
  const provider: AiProvider = settings.aiProvider || "gemini";
  const apiKey = (settings.aiApiKey || "").trim();
  if (!apiKey) throw new Error("No API key configured in Pure Node settings.");
  const model = getEffectiveModel(settings);

  let text = "";

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await requestUrl({
      url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4
        }
      }),
      throw: false
    });
    const json = res.json as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    } | null;
    if (res.status >= 400) {
      throw new Error(`Gemini error: ${json?.error?.message || `HTTP ${res.status}`}`);
    }
    text = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } else if (provider === "openai") {
    const res = await requestUrl({
      url: "https://api.openai.com/v1/chat/completions",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      }),
      throw: false
    });
    const json = res.json as {
      error?: { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    } | null;
    if (res.status >= 400) {
      throw new Error(`OpenAI error: ${json?.error?.message || `HTTP ${res.status}`}`);
    }
    text = json?.choices?.[0]?.message?.content || "";
  } else {
    const res = await requestUrl({
      url: "https://api.anthropic.com/v1/messages",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        temperature: 0.4,
        system: `${systemPrompt}\nAlways respond with valid JSON only—no markdown fences or commentary.`,
        messages: [{ role: "user", content: userPrompt }]
      }),
      throw: false
    });
    const json = res.json as {
      error?: { message?: string };
      content?: Array<{ text?: string }>;
    } | null;
    if (res.status >= 400) {
      throw new Error(`Anthropic error: ${json?.error?.message || `HTTP ${res.status}`}`);
    }
    text = json?.content?.[0]?.text || "";
  }

  if (!text) throw new Error("Empty response from AI provider.");
  return JSON.parse(extractJsonBlock(text)) as T;
}

export async function listAvailableModels(
  provider: AiProvider,
  apiKey: string
): Promise<AiModelOption[]> {
  const key = apiKey.trim();
  if (!key) return [];

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
      key
    )}&pageSize=100`;
    const res = await requestUrl({ url, method: "GET", throw: false });
    const json = res.json as {
      error?: { message?: string };
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
    } | null;
    if (res.status >= 400) {
      throw new Error(`Gemini error: ${json?.error?.message || `HTTP ${res.status}`}`);
    }
    const raw = Array.isArray(json?.models) ? json.models : [];
    return raw
      .filter((m) => {
        const methods = m.supportedGenerationMethods || [];
        const id = (m.name || "").replace(/^models\//, "");
        if (!methods.includes("generateContent")) return false;
        if (!id.toLowerCase().includes("gemini")) return false;
        if (/(embedding|imagen|veo|tts|audio|live|robotics|computer-use)/i.test(id)) return false;
        return true;
      })
      .map((m) => {
        const id = (m.name || "").replace(/^models\//, "");
        const label = m.displayName && m.displayName !== id ? `${m.displayName} (${id})` : id;
        return { id, label };
      })
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  if (provider === "openai") {
    const res = await requestUrl({
      url: "https://api.openai.com/v1/models",
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      throw: false
    });
    const json = res.json as {
      error?: { message?: string };
      data?: Array<{ id?: string; created?: number }>;
    } | null;
    if (res.status >= 400) {
      throw new Error(`OpenAI error: ${json?.error?.message || `HTTP ${res.status}`}`);
    }
    const raw = Array.isArray(json?.data) ? json.data : [];
    return raw
      .filter((m) => {
        const id = m.id || "";
        if (!/^(gpt-|o[1-9]|chatgpt-)/i.test(id)) return false;
        if (/(realtime|audio|transcribe|tts|search|image|instruct|embedding|moderation|whisper|dall-e)/i.test(id)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (b.created || 0) - (a.created || 0) || (a.id || "").localeCompare(b.id || ""))
      .map((m) => ({ id: m.id!, label: m.id! }));
  }

  const res = await requestUrl({
    url: "https://api.anthropic.com/v1/models?limit=100",
    method: "GET",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01"
    },
    throw: false
  });
  const json = res.json as {
    error?: { message?: string };
    data?: Array<{ id?: string; display_name?: string }>;
  } | null;
  if (res.status >= 400) {
    throw new Error(`Anthropic error: ${json?.error?.message || `HTTP ${res.status}`}`);
  }
  const raw = Array.isArray(json?.data) ? json.data : [];
  return raw
    .filter((m) => Boolean(m.id))
    .map((m) => ({
      id: m.id!,
      label: m.display_name && m.display_name !== m.id ? `${m.display_name} (${m.id})` : m.id!
    }));
}

export async function testAiConnection(
  settings: PureNodeSettings
): Promise<{ ok: boolean; message: string }> {
  try {
    const model = getEffectiveModel(settings);
    const data = await callAiJson<{ ok?: boolean }>(
      settings,
      'Return JSON: {"ok": true}',
      "Ping"
    );
    if (data && typeof data === "object") {
      return { ok: true, message: `Connected (${settings.aiProvider} · ${model})` };
    }
    return { ok: false, message: "Unexpected response format." };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export function serializeOutlineForAi(roots: MindNode[]): string {
  const lines: string[] = [];
  const walk = (n: MindNode, depth: number) => {
    const indent = "  ".repeat(depth);
    const taskPrefix = n.isTask ? (n.taskChecked ? "[x] " : "[ ] ") : "";
    lines.push(`${indent}- ${taskPrefix}${n.text}`);
    if (n.note && n.note.trim()) {
      lines.push(`${indent}  (Note: ${n.note.trim().slice(0, 4000)})`);
    }
    for (const c of n.children) walk(c, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  return lines.join("\n").slice(0, 80000);
}

function sanitizeDrafts(raw: unknown): AiNodeDraft[] {
  if (!Array.isArray(raw)) return [];
  const out: AiNodeDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === "string" ? obj.text.trim() : "";
    if (!text) continue;
    out.push({
      text,
      note: typeof obj.note === "string" && obj.note.trim() ? obj.note.trim() : undefined,
      isTask: obj.isTask === true ? true : undefined,
      children: sanitizeDrafts(obj.children)
    });
  }
  return out;
}

export async function runMindMapAiPrompt(
  settings: PureNodeSettings,
  instruction: string,
  selectedNode: MindNode,
  roots: MindNode[]
): Promise<{ nodes: AiNodeDraft[]; note?: string }> {
  const outline = serializeOutlineForAi(roots);
  const existingChildren = selectedNode.children.map((c) => c.text);

  const systemPrompt = `You are a mind-mapping AI assistant inside Obsidian's Pure Node plugin.
Given the user's mind map outline, the currently selected node, and the user's instruction, return concise, high-signal child nodes (optionally nested 1-2 levels deep) and/or an optional note for the selected node.
Keep node labels short and scannable (typically 2-7 words, like MindNode).
Do not duplicate existing children of the selected node.

Return JSON with this exact shape:
{
  "nodes": [
    {
      "text": "Short branch label",
      "isTask": false,
      "note": "Optional brief detail",
      "children": [
        { "text": "Optional sub-item" }
      ]
    }
  ],
  "note": "Optional concise note to attach to the selected node if requested (omit or null otherwise)"
}`;

  const userPrompt = `Instruction: ${instruction}

Selected Node: "${selectedNode.text}"
Existing Children of Selected Node: ${JSON.stringify(existingChildren)}

Full Mind Map Outline:
${outline}`;

  const res = await callAiJson<{ nodes?: unknown; note?: unknown }>(
    settings,
    systemPrompt,
    userPrompt
  );

  return {
    nodes: sanitizeDrafts(res.nodes),
    note: typeof res.note === "string" && res.note.trim() ? res.note.trim() : undefined
  };
}

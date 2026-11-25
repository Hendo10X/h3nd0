// The few settings that matter most. Parsed defensively, like the session file: a bad value
// falls back to its default instead of stopping the app.

export interface Settings {
  editorFontSize: number;
  wordWrap: boolean;
  autoSave: "off" | "afterDelay";
  defaultAgent: "claude" | "gemini";
}

export const FONT_SIZE_MIN = 11;
export const FONT_SIZE_MAX = 20;
export const AUTO_SAVE_DELAY_MS = 1000;

export const DEFAULT_SETTINGS: Settings = {
  editorFontSize: 13,
  wordWrap: false,
  autoSave: "off",
  defaultAgent: "claude",
};

export function parseSettings(text: string | null): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  const size = raw.editorFontSize;
  return {
    editorFontSize:
      typeof size === "number" && Number.isInteger(size) && size >= FONT_SIZE_MIN && size <= FONT_SIZE_MAX ? size : DEFAULT_SETTINGS.editorFontSize,
    wordWrap: typeof raw.wordWrap === "boolean" ? raw.wordWrap : DEFAULT_SETTINGS.wordWrap,
    autoSave: raw.autoSave === "afterDelay" ? "afterDelay" : "off",
    defaultAgent: raw.defaultAgent === "gemini" ? "gemini" : "claude",
  };
}

import { loadConfig } from "./config-store.js";
import type { AiConfig } from "../types.js";

// ── AI Provider presets ──

export interface AiProvider {
  name: string;
  value: string;
  endpoint: string;
  model: string;
  free?: boolean;
}

export const AI_PROVIDERS: AiProvider[] = [
  { name: "OpenAI", value: "openai", endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
  { name: "DeepSeek", value: "deepseek", endpoint: "https://api.deepseek.com/v1/chat/completions", model: "deepseek-chat" },
  { name: "通义千问 (DashScope)", value: "dashscope", endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions", model: "qwen-plus" },
  { name: "Moonshot (Kimi)", value: "moonshot", endpoint: "https://api.moonshot.cn/v1/chat/completions", model: "moonshot-v1-8k" },
  { name: "OpenCode (免费)", value: "opencode", endpoint: "https://opencode.ai/zen/v1/chat/completions", model: "big-pickle", free: true },
  { name: "自定义 (OpenAI 兼容)", value: "custom", endpoint: "", model: "" },
];

// ── Config reading ──

function isFreeProvider(value?: string): boolean {
  return AI_PROVIDERS.some((p) => p.value === value && p.free);
}

function isUsableAiConfig(config?: Partial<AiConfig>): config is AiConfig {
  return !!config?.model && !!config.endpoint && (!!config.apiKey || isFreeProvider(config.provider));
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readChatCompletionContent(data: unknown): string {
  if (!isRecord(data) || !Array.isArray(data.choices)) return "";
  const first = data.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return "";
  const content = first.message.content;
  return typeof content === "string" ? content.trim() : "";
}

export function getAiConfig(profileName?: string): AiConfig | null {
  const config = loadConfig();

  const selectedProfile = profileName || process.env.GX_AI_PROFILE || config.activeAiProfile;
  if (selectedProfile) {
    const profile = config.aiProfiles?.[selectedProfile];
    if (isUsableAiConfig(profile)) return profile;
  }

  // 优先读顶层 ai，fallback 到 commit.ai
  if (isUsableAiConfig(config.ai)) return config.ai;

  if (config.commit?.ai) {
    if (config.commit.ai.apiKey || isFreeProvider(config.commit.ai.provider)) {
      return {
        provider: config.commit.ai.provider,
        model: config.commit.ai.model || "gpt-4o-mini",
        endpoint: config.commit.ai.endpoint || "https://api.openai.com/v1/chat/completions",
        apiKey: config.commit.ai.apiKey || "",
      };
    }
  }
  // 检查环境变量
  const envKey = process.env.GX_AI_KEY;
  if (envKey) {
    return {
      model: "gpt-4o-mini",
      endpoint: "https://api.openai.com/v1/chat/completions",
      apiKey: envKey,
    };
  }
  return null;
}

// ── Endpoint validation ──

export function normalizeEndpoint(endpoint: string): string {
  let url = endpoint.trim().replace(/\/+$/, "");
  if (!url.endsWith("/chat/completions")) {
    if (url.endsWith("/v1")) {
      url += "/chat/completions";
    } else if (url.endsWith("/v1/")) {
      url += "chat/completions";
    } else {
      url += "/v1/chat/completions";
    }
  }
  return url;
}

// ── API call ──

export async function callAiApi(
  endpoint: string,
  apiKey: string,
  model: string,
  prompt: string
): Promise<string> {
  const url = normalizeEndpoint(endpoint);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
        max_tokens: 1500,
      }),
    });
  } catch (err) {
    throw new Error(`Network error: ${errorMessage(err)}`);
  }

  if (!res.ok) {
    const body = await res.text();
    if (res.status === 405) {
      throw new Error(
        `API ${res.status}: Method Not Allowed — the endpoint URL may be incorrect.\n` +
        `  Expected: .../v1/chat/completions\n` +
        `  Got: ${url}\n` +
        `  Tip: check your AI provider endpoint in 'gx config ai'`
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`API ${res.status}: Authentication failed — check your API key.`);
    }
    throw new Error(`API ${res.status}: ${body.slice(0, 200)}`);
  }

  const data: unknown = await res.json();
  const text = readChatCompletionContent(data);
  if (!text) throw new Error("Empty response from AI");

  return text;
}

// ── Connection test ──

export async function testAiConnection(
  endpoint: string,
  apiKey: string,
  model: string
): Promise<{ success: boolean; message: string }> {
  try {
    const reply = await callAiApi(endpoint, apiKey, model, "Say 'Hello' in one word.");
    return { success: true, message: reply };
  } catch (err) {
    return { success: false, message: errorMessage(err) };
  }
}

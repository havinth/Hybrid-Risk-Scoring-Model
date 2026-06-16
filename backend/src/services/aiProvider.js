import OpenAI from "openai";
import { config } from "../config.js";

const PROVIDER_OPENAI = "openai";
const PROVIDER_OLLAMA = "ollama";
const LABEL_OPENAI = "ChatGPT";
const LABEL_OLLAMA = "Ollama";
const LABEL_LOCAL = "local-fallback";

let openaiClient;

function isOpenAIConfigured() {
  return config.aiProvider === PROVIDER_OPENAI && Boolean(config.openaiApiKey);
}

function isOllamaConfigured() {
  return config.aiProvider === PROVIDER_OLLAMA && Boolean(config.ollamaBaseUrl) && Boolean(config.ollamaModel);
}

function getOpenAIClient() {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: config.openaiApiKey });
  }
  return openaiClient;
}

function tryParseJson(text) {
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;

    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function localResult({ fallbackText = "", fallbackJson = null, reason = "not_configured" }) {
  return {
    provider: LABEL_LOCAL,
    usedFallback: true,
    reason,
    text: fallbackText || (fallbackJson ? JSON.stringify(fallbackJson, null, 2) : ""),
    json: fallbackJson
  };
}

export function getAIProviderLabel() {
  if (isOllamaConfigured()) return LABEL_OLLAMA;
  return isOpenAIConfigured() ? LABEL_OPENAI : LABEL_LOCAL;
}

async function generateWithOllama({ systemPrompt, userPrompt, jsonMode }) {
  const response = await fetch(`${config.ollamaBaseUrl.replace(/\/$/, "")}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.ollamaModel,
      system: systemPrompt,
      prompt: userPrompt,
      stream: false,
      ...(jsonMode ? { format: "json" } : {})
    })
  });

  if (!response.ok) {
    throw new Error(`Ollama returned ${response.status}`);
  }

  const data = await response.json();
  return data?.response || "";
}

export async function generateAIResponse({
  systemPrompt,
  userPrompt,
  jsonMode = false,
  fallbackText = "",
  fallbackJson = null
}) {
  if (!isOpenAIConfigured() && !isOllamaConfigured()) {
    return localResult({ fallbackText, fallbackJson });
  }

  try {
    if (isOllamaConfigured()) {
      const text = await generateWithOllama({ systemPrompt, userPrompt, jsonMode });
      const json = jsonMode ? tryParseJson(text) : null;
      return {
        provider: LABEL_OLLAMA,
        usedFallback: false,
        text,
        json,
        invalidJson: jsonMode && !json
      };
    }

    const response = await getOpenAIClient().responses.create({
      model: config.openaiModel,
      instructions: systemPrompt,
      input: userPrompt,
      store: false,
      ...(jsonMode ? { text: { format: { type: "json_object" } } } : {})
    });

    const text = response.output_text || "";
    const json = jsonMode ? tryParseJson(text) : null;
    return {
      provider: LABEL_OPENAI,
      usedFallback: false,
      text,
      json,
      invalidJson: jsonMode && !json
    };
  } catch {
    return localResult({ fallbackText, fallbackJson, reason: "provider_error" });
  }
}

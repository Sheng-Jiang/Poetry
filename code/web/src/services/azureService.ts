import type { PoemReference } from '@poetry/core';
import type { GenerationLogPayload } from './aiProvider';

// Azure OpenAI 默认模型（通过后端中继时，后端从环境变量读取部署名）。
// Power-user 直连路径使用此部署名。
const DEFAULT_DEPLOYMENT = 'gpt-4o';

// 同源中继（与 geminiService 一致，Azure Functions 部署后由 reverse proxy 转发）。
const API_BASE = '/api';

// ─── Power-user 直连 Azure OpenAI 的配置 ───────────────────────────
// 仅当用户在"高级"中填入自己的 Azure OpenAI key 时使用。
// 默认走后端中继，不需要这些值。
const AZURE_ENDPOINT = import.meta.env.VITE_AZURE_OPENAI_ENDPOINT ?? '';
const AZURE_API_VERSION = '2024-12-01-preview';

/** Stable anonymous id so the backend can rate-limit and group HITL data. */
function clientId(): string {
  let id = localStorage.getItem('client_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('client_id', id);
  }
  return id;
}

function proxyHeaders(): HeadersInit {
  return { 'Content-Type': 'application/json', 'X-Client-Id': clientId() };
}

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (data?.error) {
      // Azure OpenAI error format: { error: { message, code } }
      const msg = typeof data.error === 'string' ? data.error : data.error?.message;
      if (msg) return msg as string;
    }
  } catch {
    /* ignore */
  }
  if (res.status === 429) return '今日生成次数已达上限，请明日再来，或在「高级」中填入自己的 API Key。';
  return `服务暂时不可用（${res.status}）`;
}

// ─── Azure OpenAI direct call helpers (power-user path) ───────────
// Uses the REST API directly to avoid pulling in the full openai npm package
// into the browser bundle. The openai package is only used in azure-api/.

function azureUrl(deployment: string, path: string): string {
  return `${AZURE_ENDPOINT}/openai/deployments/${deployment}/${path}?api-version=${AZURE_API_VERSION}`;
}

function azureHeaders(apiKey: string): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'api-key': apiKey,
  };
}

/**
 * Detects the mood/sentiment from user-inputted text.
 * Returns a concise Chinese phrase (≤15 chars).
 */
export async function detectMood(apiKey: string, text: string): Promise<string> {
  const { buildMoodPrompt, parseMoodReply } = await import('./prompts');
  const raw = await completeImpl(apiKey, buildMoodPrompt(text), 'mood');
  return parseMoodReply(raw);
}

/**
 * Best-effort RAG retrieval of classical lines closest to the user's text.
 * Returns [] on any failure so generation can proceed ungrounded.
 */
export async function retrieveSimilar(
  text: string,
  topK = 5
): Promise<PoemReference[]> {
  try {
    const res = await fetch(`${API_BASE}/retrieve`, {
      method: 'POST',
      headers: proxyHeaders(),
      body: JSON.stringify({ text, topK }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: PoemReference[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

/**
 * Streams a generation. Uses the user's own Azure key (direct Azure OpenAI)
 * when present, otherwise the same-origin proxy. Returns the accumulated text.
 */
export async function generateStream(
  apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  // Power-user / local-dev path: call Azure OpenAI directly with a personal key.
  if (apiKey.trim() && AZURE_ENDPOINT) {
    const res = await fetch(azureUrl(DEFAULT_DEPLOYMENT, 'chat/completions'), {
      method: 'POST',
      headers: azureHeaders(apiKey),
      body: JSON.stringify({
        messages: [{ role: 'user', content: prompt }],
        stream: true,
      }),
    });
    if (!res.ok || !res.body) {
      throw new Error(await readError(res));
    }
    return readSSEStream(res.body, onChunk);
  }

  // Default path: stream Server-Sent Events from the proxy.
  const res = await fetch(`${API_BASE}/generate`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok || !res.body) {
    throw new Error(await readError(res));
  }
  return readSSEStream(res.body, onChunk);
}

/**
 * Single-shot completion (correction rounds + mood). Same dual path as above.
 */
export async function generateContent(apiKey: string, prompt: string): Promise<string> {
  return completeImpl(apiKey, prompt, 'complete');
}

async function completeImpl(
  apiKey: string,
  prompt: string,
  route: 'complete' | 'mood'
): Promise<string> {
  if (apiKey.trim() && AZURE_ENDPOINT) {
    const res = await fetch(azureUrl(DEFAULT_DEPLOYMENT, 'chat/completions'), {
      method: 'POST',
      headers: azureHeaders(apiKey),
      body: JSON.stringify({
        messages: [{ role: 'user', content: prompt }],
        stream: false,
      }),
    });
    if (!res.ok) {
      throw new Error(await readError(res));
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? '';
  }

  const res = await fetch(`${API_BASE}/${route}`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify({ prompt }),
  });
  if (!res.ok) {
    throw new Error(await readError(res));
  }
  const data = (await res.json()) as { text?: string };
  return data.text ?? '';
}

/**
 * Best-effort HITL logging of a finished generation to the backend.
 * Never throws — failures are swallowed.
 */
export async function logGeneration(payload: GenerationLogPayload): Promise<void> {
  try {
    await fetch(`${API_BASE}/log`, {
      method: 'POST',
      headers: proxyHeaders(),
      body: JSON.stringify({ ...payload, provider: 'azure', model: DEFAULT_DEPLOYMENT }),
    });
  } catch {
    /* logging is non-essential — ignore network/proxy errors */
  }
}

// ─── Shared SSE stream reader ─────────────────────────────────────
// Works for both the Azure OpenAI direct response and the proxy SSE format,
// since the proxy uses the same `data: {text}` / `data: [DONE]` protocol.

async function readSSEStream(
  body: ReadableStream<Uint8Array>,
  onChunk: (accumulated: string) => void
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';
    for (const event of events) {
      const dataLine = event.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      const payload = dataLine.slice(5).trim();
      if (payload === '[DONE]' || !payload) continue;
      try {
        const parsed = JSON.parse(payload) as {
          text?: string;
          error?: string;
          choices?: Array<{ delta?: { content?: string } }>;
        };
        if (parsed.error) throw new Error(parsed.error);
        // Azure OpenAI streaming format: choices[0].delta.content
        const text = parsed.text ?? parsed.choices?.[0]?.delta?.content;
        if (text) {
          accumulated += text;
          onChunk(accumulated);
        }
      } catch (err) {
        if (err instanceof Error && err.message && !err.message.includes('JSON')) {
          throw err;
        }
      }
    }
  }

  return accumulated;
}

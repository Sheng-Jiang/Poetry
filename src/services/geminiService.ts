import { GoogleGenAI } from '@google/genai';
import type { PoemForm, AgenticIteration, PoemReference } from '@poetry/core';
import { buildMoodPrompt, parseMoodReply } from './prompts';

const MODEL = 'gemini-2.5-flash';
// Disable gemini-2.5-flash's default thinking: it adds ~10–30s/call and delays
// the first streamed byte. The agentic loop recovers any 格律 accuracy. Mirrors
// the backend proxy (functions/src/gemini.ts) so the personal-key path is as fast.
const NO_THINKING = { thinkingConfig: { thinkingBudget: 0 } } as const;
// Same-origin proxy (Firebase Hosting rewrites /api/** → the `api` Cloud Function).
const API_BASE = '/api';

let aiInstance: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAI(apiKey: string): GoogleGenAI {
  if (!aiInstance || cachedApiKey !== apiKey) {
    aiInstance = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return aiInstance;
}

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
    if (data?.error) return data.error as string;
  } catch {
    /* ignore */
  }
  if (res.status === 429) return '今日生成次数已达上限，请明日再来，或在「高级」中填入自己的 API Key。';
  return `服务暂时不可用（${res.status}）`;
}

/**
 * Detects the mood/sentiment from user-inputted text.
 * Returns a concise Chinese phrase (≤15 chars).
 */
export async function detectMood(apiKey: string, text: string): Promise<string> {
  const raw = await complete(apiKey, buildMoodPrompt(text), 'mood');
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
 * Streams a generation. Uses the user's own key (direct Gemini) when present,
 * otherwise the same-origin proxy. Returns the accumulated text.
 */
export async function generateStream(
  apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  // Power-user / local-dev path: call Gemini directly with a personal key.
  if (apiKey.trim()) {
    const ai = getAI(apiKey);
    const responseStream = await ai.models.generateContentStream({
      model: MODEL,
      contents: prompt,
      config: NO_THINKING,
    });
    let accumulated = '';
    for await (const chunk of responseStream) {
      if (chunk.text) {
        accumulated += chunk.text;
        onChunk(accumulated);
      }
    }
    return accumulated;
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

  const reader = res.body.getReader();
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
        const parsed = JSON.parse(payload) as { text?: string; error?: string };
        if (parsed.error) throw new Error(parsed.error);
        if (parsed.text) {
          accumulated += parsed.text;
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

/**
 * Single-shot completion (correction rounds + mood). Same dual path as above.
 */
export async function generateContent(apiKey: string, prompt: string): Promise<string> {
  return complete(apiKey, prompt, 'complete');
}

async function complete(
  apiKey: string,
  prompt: string,
  route: 'complete' | 'mood'
): Promise<string> {
  if (apiKey.trim()) {
    const ai = getAI(apiKey);
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: NO_THINKING,
    });
    return response.text ?? '';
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
 * Best-effort HITL logging of a finished generation to the backend (Firestore).
 * Never throws — failures (e.g. offline dev without the proxy) are swallowed.
 */
export async function logGeneration(payload: {
  inputText: string;
  form: PoemForm;
  finalPoem: string;
  fullMarkdown: string;
  iterations: AgenticIteration[];
  totalRounds: number;
  isFullyValid: boolean;
}): Promise<void> {
  try {
    await fetch(`${API_BASE}/log`, {
      method: 'POST',
      headers: proxyHeaders(),
      body: JSON.stringify({ ...payload, provider: 'gemini', model: MODEL }),
    });
  } catch {
    /* logging is non-essential — ignore network/proxy errors */
  }
}

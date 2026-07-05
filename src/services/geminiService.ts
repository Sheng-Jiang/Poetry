import { GoogleGenAI } from '@google/genai';
import type { PoemForm, AgenticIteration, PoemReference } from '@poetry/core';
import { FORM_LABELS } from '@poetry/core';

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
  const prompt = `请分析以下这段话表达了什么样的意境、情感或画面。请用非常精炼的中文短句（不超过 15 个字）概括，不要有任何其他解释或前缀。例如："雨夜的思乡之愁"、"对大自然美景的赞美"、"惆怅的离别之情"。
输入文本：
"${text}"`;

  const raw = await complete(apiKey, prompt, 'mood');
  return raw.trim().replace(/^["'【「]|["'】」]$/g, '');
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

function buildReferenceBlock(references: PoemReference[]): string {
  if (references.length === 0) return '';
  const lines = references
    .map((r) => `- 「${r.text}」——${r.dynasty}·${r.author}《${r.title}》`)
    .join('\n');
  return `

【意境相近的古人诗句（仅供借鉴其意象、用词与情感，切勿照抄原句）】：
${lines}`;
}

/**
 * Builds the initial poem generation prompt, optionally grounded on retrieved
 * classical lines (RAG).
 */
export function buildGeneratePrompt(
  text: string,
  form: PoemForm,
  references: PoemReference[] = []
): string {
  return `请根据用户输入文本所表达的意境、情感、画面与心境，为其创作一首严格符合古典格律的传统近体诗。

【输入文本】：
"${text}"${buildReferenceBlock(references)}

【创作要求】：
- 目标诗体：${FORM_LABELS[form] || form}
- 必须严格遵循《平水韵》（平声韵）。
- 绝句在第2、4句尾押韵，律诗在第2、4、6、8句尾押韵。
- 必须符合平仄规律，遵循"二四六分明，一三五不论"，绝对避免孤平、三平调。
- 如果是律诗，颔联（第3-4句）与颈联（第5-6句）必须严密对仗。

请以 Markdown 格式输出以下结构：

### 意境与情感分析
[分析你捕获到的用户文本意境与情感]

### 格律诗作
[生成的古典诗，每联一行，标点正确。例如：
白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。]

### 现代汉语译文
[诗句的现代白话译文]

### 格律与韵部解析
[说明这首诗所用的《平水韵》韵部、平仄款式以及具体的平仄设计说明]`;
}

/**
 * Builds a correction prompt that feeds checkPoem errors back to Gemini.
 */
export function buildCorrectionPrompt(
  originalPoem: string,
  errors: string[],
  form: PoemForm,
  round: number
): string {
  const errorList = errors.map((e, i) => `${i + 1}. ${e}`).join('\n');

  return `你之前生成了以下格律诗，但经过我的平水韵规则引擎检测后发现以下声律错误。请修正这些错误，同时尽量保留原诗的意境和措辞。

【当前诗作（第 ${round} 轮）】：
${originalPoem}

【检测到的声律错误】：
${errorList}

【修正要求】：
- 目标诗体：${FORM_LABELS[form] || form}
- 只修改必要的字词来修正上述声律错误
- 必须严格遵循《平水韵》，押韵句尾字必须押平声韵且属于同一韵部
- 遵循"二四六分明"，避免孤平、三平尾
- 保持诗意连贯与意境优美

请以 Markdown 格式输出以下结构：

### 格律诗作
[修正后的古典诗，每联一行，标点正确]

### 修正说明
[逐条说明你对每个错误做了什么修改]`;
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
      body: JSON.stringify(payload),
    });
  } catch {
    /* logging is non-essential — ignore network/proxy errors */
  }
}

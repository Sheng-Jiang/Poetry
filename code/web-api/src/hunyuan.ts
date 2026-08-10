/**
 * Tencent Hunyuan OpenAI-compatible Server-side Client.
 * Uses native fetch in Node.js 18+.
 * Falls back gracefully to Gemini in development if HUNYUAN_KEY is not configured.
 */

const ENDPOINT = 'https://tokenhub-intl.tencentmaas.com/v1/chat/completions';
const MODEL = 'hy3-preview';
// Generous per-attempt timeout: a full jueju/lvshi generation (or a correction
// round) can legitimately take well over 15s, and this signal stays attached
// through the entire streamed response, not just the initial connect.
const REQUEST_TIMEOUT_MS = 60000;

function getApiKey(): string | null {
  return process.env.HUNYUAN_KEY?.trim() || null;
}

/**
 * Robust fetch wrapper with exponential backoff retry for network errors and 429 rate limits.
 */
async function fetchWithRetry(url: string, options: RequestInit, retries = 3, delay = 1000): Promise<Response> {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (res.status === 429 || res.status >= 500) {
        console.warn(`混元 API 警告: HTTP ${res.status}，将在 ${delay}ms 后重试（第 ${i + 1} 次）...`);
        if (i < retries - 1) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          delay *= 2;
          continue;
        }
      }
      return res;
    } catch (err) {
      if (i === retries - 1) throw err;
      console.warn(`混元 API 网络错误: ${err}，将在 ${delay}ms 后重试（第 ${i + 1} 次）...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
  throw new Error('混元 API 重试次数耗尽');
}

/** Single-shot completion (used for correction rounds and mood detection). */
export async function complete(prompt: string): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.warn('HUNYUAN_KEY 未配置，本地开发/测试模式下将自动降级为 Gemini 模拟生成。');
    const { complete: geminiComplete } = await import('./gemini.js');
    return geminiComplete(prompt);
  }

  const res = await fetchWithRetry(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: prompt }],
      stream: false
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`混元 API 错误 (complete): HTTP ${res.status} - ${errText}`);
    throw new Error(`混元 API 错误 (complete): HTTP ${res.status} - ${errText}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? '';
}

/** Streaming completion — yields incremental text chunks. */
export async function* stream(prompt: string): AsyncGenerator<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.warn('HUNYUAN_KEY 未配置，本地开发/测试模式下将自动降级为 Gemini 模拟流式生成。');
    const { stream: geminiStream } = await import('./gemini.js');
    for await (const chunk of geminiStream(prompt)) {
      yield chunk;
    }
    return;
  }

  const res = await fetchWithRetry(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: prompt }],
      stream: true
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`混元 API 错误 (stream): HTTP ${res.status} - ${errText}`);
    throw new Error(`混元 API 错误 (stream): HTTP ${res.status} - ${errText}`);
  }

  if (!res.body) {
    throw new Error('无法从混元 API 读取响应体');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  for await (const chunk of res.body as any) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed === 'data: [DONE]') continue;
      if (trimmed.startsWith('data: ')) {
        const jsonStr = trimmed.slice(6).trim();
        try {
          const parsed = JSON.parse(jsonStr);
          const content = parsed.choices?.[0]?.delta?.content;
          if (content) {
            yield content;
          }
        } catch {
          // ignore parsing error on partial lines
        }
      }
    }
  }
}

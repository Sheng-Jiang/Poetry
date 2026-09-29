/**
 * Tencent Hunyuan OpenAI-compatible Server-side Client.
 * Uses native fetch in Node.js 18+.
 * Falls back gracefully to Gemini in development if HUNYUAN_KEY is not configured.
 */

// 注意：本 flavor 用的是 TokenHub 国际站（tokenhub-intl），与小程序侧的非国际站
// （tokenhub.tencentmaas.com）不是同一个网关，API Key 也不通用 —— 同一个 Key 打
// 非国际站会返回 401002「API Key 不存在」。因此这里的 model ID 必须按国际站的
// 服务 ID 填（2026-09-29 实测：hy3 可用，hy3-preview 已下线）。
const ENDPOINT = 'https://tokenhub-intl.tencentmaas.com/v1/chat/completions';
const MODEL = 'hy3';

/**
 * hy3 在国际站默认开启深度思考。实测同一首七绝：开启时 wall 47.7s / 2421 个
 * reasoning 帧，关闭后 2.2s / 0 帧，成诗质量相当。本 flavor 的 /api/** 经
 * Hosting rewrite 代理，单请求硬上限 60s —— 思考模式会顶到这个上限，再叠加
 * 一次修正轮，诗人卡片就会报「今日灵感全无」。故显式关闭，与小程序侧处理
 * qwen3.5-plus / glm-5.2 同理。
 * 注意参数名：hy3 认 `thinking.type`，`enable_thinking:false` 实测无效。
 */
const NO_THINKING = { thinking: { type: 'disabled' } };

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
      stream: false,
      ...NO_THINKING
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
      stream: true,
      ...NO_THINKING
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

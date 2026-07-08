/**
 * Tencent Hunyuan OpenAI-compatible Server-side Client.
 * Uses native fetch in Node.js 18+.
 * Falls back gracefully to Gemini in development if HUNYUAN_KEY is not configured.
 */

const ENDPOINT = 'https://api.hunyuan.cloud.tencent.com/v1/chat/completions';
const MODEL = 'hunyuan-turbo';

function getApiKey(): string | null {
  return process.env.HUNYUAN_KEY || null;
}

/** Single-shot completion (used for correction rounds and mood detection). */
export async function complete(prompt: string): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.warn('HUNYUAN_KEY 未配置，本地开发/测试模式下将自动降级为 Gemini 模拟生成。');
    const { complete: geminiComplete } = await import('./gemini.js');
    return geminiComplete(prompt);
  }

  const res = await fetch(ENDPOINT, {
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

  const res = await fetch(ENDPOINT, {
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

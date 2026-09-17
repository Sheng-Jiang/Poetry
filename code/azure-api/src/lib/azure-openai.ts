/**
 * Azure OpenAI 客户端封装。
 *
 * 所有 Azure OpenAI 调用都经过这一层。支持两种认证：
 * 1. API Key（AZURE_OPENAI_API_KEY）—— 本地开发 / 快速验证
 * 2. 托管标识（DefaultAzureCredential）—— 生产部署，代码里不出现明文密钥
 *
 * 重要约定：
 * - 部署名从环境变量读取，不硬编码
 * - 超时设置要足够长（模型生成诗句 + agentic 修正可能很慢）
 * - 每次重试必须新建 AbortSignal.timeout()（复用会导致后续重试瞬间失败）
 */

import { AzureOpenAI } from 'openai';
import { DefaultAzureCredential, type TokenCredential } from '@azure/identity';

const REQUEST_TIMEOUT_MS = 120_000; // 2 分钟，覆盖最慢的生成场景
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000;

let clientInstance: AzureOpenAI | null = null;

function getEndpoint(): string {
  const ep = process.env.AZURE_OPENAI_ENDPOINT;
  if (!ep) throw new Error('AZURE_OPENAI_ENDPOINT 未配置');
  return ep;
}

function getDeployment(envVar = 'AZURE_OPENAI_DEPLOYMENT'): string {
  const d = process.env[envVar];
  if (!d) throw new Error(`${envVar} 未配置`);
  return d;
}

export function getAzureOpenAIClient(): AzureOpenAI {
  return getClient();
}

export function getClient(): AzureOpenAI {
  if (clientInstance) return clientInstance;

  const apiKey = process.env.AZURE_OPENAI_API_KEY;
  const endpoint = getEndpoint();

  if (apiKey) {
    // API Key 认证（本地开发）
    clientInstance = new AzureOpenAI({
      apiKey,
      endpoint,
      apiVersion: '2024-12-01-preview',
    });
  } else {
    // 托管标识（生产部署）——Demo 6 步骤 1 会 grep 代码找 `key =`
    const credential: TokenCredential = new DefaultAzureCredential();
    clientInstance = new AzureOpenAI({
      azureADTokenProvider: () =>
        credential.getToken('https://cognitiveservices.azure.com/.default')
          .then((t) => t?.token ?? ''),
      endpoint,
      apiVersion: '2024-12-01-preview',
    });
  }

  return clientInstance;
}

/**
 * Robust fetch wrapper: retries on 429/5xx with exponential backoff.
 * Each attempt gets a FRESH AbortSignal.timeout() — sharing one across retries
 * causes all retries after the first slow call to fail instantly (learned from
 * the mini-program flavor, see CLAUDE.md).
 */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let delay = RETRY_DELAY_MS;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      const status = err?.status ?? err?.response?.status;
      if (status === 429 || (status && status >= 500)) {
        if (attempt < MAX_RETRIES - 1) {
          console.warn(`Azure OpenAI: HTTP ${status}，${delay}ms 后重试（第 ${attempt + 1} 次）`);
          await new Promise((r) => setTimeout(r, delay));
          delay *= 2;
          continue;
        }
      }
      throw err;
    }
  }
  throw new Error('Azure OpenAI 重试次数耗尽');
}

/** Single-shot completion. */
export async function complete(
  prompt: string,
  deploymentEnv = 'AZURE_OPENAI_DEPLOYMENT'
): Promise<string> {
  const deployment = getDeployment(deploymentEnv);
  const client = getClient();

  return withRetry(async () => {
    const res = await client.chat.completions.create(
      {
        model: deployment,
        messages: [{ role: 'user', content: prompt }],
      },
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    );
    return res.choices?.[0]?.message?.content ?? '';
  });
}

/** Streaming completion — yields incremental text chunks. */
export async function* stream(
  prompt: string,
  deploymentEnv = 'AZURE_OPENAI_DEPLOYMENT'
): AsyncGenerator<string> {
  const deployment = getDeployment(deploymentEnv);
  const client = getClient();

  const response = await withRetry(async () => {
    return client.chat.completions.create(
      {
        model: deployment,
        messages: [{ role: 'user', content: prompt }],
        stream: true,
      },
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    );
  });

  for await (const chunk of response) {
    const content = chunk.choices?.[0]?.delta?.content;
    if (content) yield content;
  }
}

/** Embeds a batch of texts using text-embedding-3-small. Returns 1536-dim vectors. */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const deployment = getDeployment('AZURE_EMBEDDING_DEPLOYMENT');
  const client = getClient();

  return withRetry(async () => {
    const res = await client.embeddings.create(
      {
        model: deployment,
        input: texts,
      },
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    );
    return res.data.map((d) => d.embedding);
  });
}

/** Embeds a single text. */
export async function embed(text: string): Promise<number[]> {
  return (await embedBatch([text]))[0];
}

/**
 * 允许调用的部署名称白名单。
 *
 * 防止客户端传入任意 deployment 探测内部资源或消耗未经允许的模型配额。
 * 允许调用：
 * 1. process.env.AZURE_OPENAI_DEPLOYMENT（默认 'gpt-4o'）
 * 2. process.env.AZURE_POET_GPT4O_DEPLOYMENT
 * 3. process.env.AZURE_POET_GPT41_MINI_DEPLOYMENT
 * 4. 公开别名：'gpt-4o', 'gpt-4.1-mini'
 */
export function getAllowedDeployments(): Set<string> {
  const allowed = new Set<string>();

  const main = process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
  allowed.add(main);

  if (process.env.AZURE_POET_GPT4O_DEPLOYMENT) {
    allowed.add(process.env.AZURE_POET_GPT4O_DEPLOYMENT);
  }
  if (process.env.AZURE_POET_GPT41_MINI_DEPLOYMENT) {
    allowed.add(process.env.AZURE_POET_GPT41_MINI_DEPLOYMENT);
  }

  allowed.add('gpt-4o');
  allowed.add('gpt-4.1-mini');

  return allowed;
}

/**
 * 将客户端传入的模型标识/部署名解析为服务端合法的真实部署名。
 * 入参类型为 unknown 以防御非字符串输入（如数字、对象等畸形 JSON）。
 * 若未提供或为 null/undefined，返回默认部署；若提供了未授权、非字符串或畸形输入，返回 null。
 */
export function resolveDeployment(requested?: unknown): string | null {
  if (requested === undefined || requested === null) {
    return process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
  }

  if (typeof requested !== 'string') {
    return null;
  }

  const clean = requested.trim();
  if (!clean || clean.length > 64) {
    return null;
  }

  const allowed = getAllowedDeployments();

  if (!allowed.has(clean)) {
    return null;
  }

  if (clean === 'gpt-4o') {
    return (
      process.env.AZURE_POET_GPT4O_DEPLOYMENT ||
      process.env.AZURE_OPENAI_DEPLOYMENT ||
      'gpt-4o'
    );
  }
  if (clean === 'gpt-4.1-mini') {
    return process.env.AZURE_POET_GPT41_MINI_DEPLOYMENT || 'gpt-4.1-mini';
  }

  return clean;
}

/**
 * Complete with a specific deployment name (for poet routing).
 * Used by the generate/complete functions when the client specifies a deployment.
 */
export async function completeWithDeployment(
  prompt: string,
  deployment: string
): Promise<string> {
  const resolved = resolveDeployment(deployment);
  if (!resolved) {
    throw new Error(`不支持的模型部署: ${deployment}`);
  }
  const client = getClient();

  return withRetry(async () => {
    const res = await client.chat.completions.create(
      {
        model: resolved,
        messages: [{ role: 'user', content: prompt }],
      },
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    );
    return res.choices?.[0]?.message?.content ?? '';
  });
}

/** Stream with a specific deployment name (for poet routing). */
export async function* streamWithDeployment(
  prompt: string,
  deployment: string
): AsyncGenerator<string> {
  const resolved = resolveDeployment(deployment);
  if (!resolved) {
    throw new Error(`不支持的模型部署: ${deployment}`);
  }
  const client = getClient();

  const response = await withRetry(async () => {
    return client.chat.completions.create(
      {
        model: resolved,
        messages: [{ role: 'user', content: prompt }],
        stream: true,
      },
      { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    );
  });

  for await (const chunk of response) {
    const content = chunk.choices?.[0]?.delta?.content;
    if (content) yield content;
  }
}

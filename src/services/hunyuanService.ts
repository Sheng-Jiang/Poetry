import cloudbase from '@cloudbase/js-sdk';
import type { PoemReference } from '@poetry/core';
import { buildMoodPrompt, parseMoodReply } from './prompts';
import type { GenerationLogPayload } from './aiProvider';

// CloudBase AI 大模型直连（混元）：匿名登录 + publishable key，密钥不存在于任何地方，
// 用量走环境的 token 资源包。文档：https://docs.cloudbase.net/ai/model/web-access
const MODEL = 'hunyuan-turbos-latest';
const PROVIDER = 'hunyuan-exp';

type App = ReturnType<typeof cloudbase.init>;

let appPromise: Promise<App> | null = null;

/** 惰性初始化 + 匿名登录，全模块共享；失败时清空以便下次调用重试。 */
function getApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const app = cloudbase.init({
        env: import.meta.env.VITE_TCB_ENV_ID,
        accessKey: import.meta.env.VITE_TCB_ACCESS_KEY,
      });
      const { error } = await app.auth().signInAnonymously();
      if (error) throw new Error(error.message ?? String(error));
      return app;
    })().catch((err: unknown) => {
      appPromise = null;
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`CloudBase 初始化失败: ${detail}`);
    });
  }
  return appPromise;
}

async function getModel() {
  return (await getApp()).ai().createModel(PROVIDER);
}

/** 流式生成。apiKey 参数为兼容 provider 接口保留，混元路径不使用。 */
export async function generateStream(
  _apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  const model = await getModel();
  const res = await model.streamText({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
  });
  let accumulated = '';
  for await (const text of res.textStream) {
    accumulated += text;
    onChunk(accumulated);
  }
  return accumulated;
}

/** 单次补全（修正轮 + 意境识别）。 */
export async function generateContent(_apiKey: string, prompt: string): Promise<string> {
  const model = await getModel();
  const res = await model.generateText({
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
  });
  return res.text ?? '';
}

export async function detectMood(apiKey: string, text: string): Promise<string> {
  return parseMoodReply(await generateContent(apiKey, buildMoodPrompt(text)));
}

/** CloudBase 侧暂无向量检索（RAG 延后），返回空数组让生成走无参照路径。 */
export async function retrieveSimilar(
  _text: string,
  _topK?: number
): Promise<PoemReference[]> {
  return [];
}

/** HITL 日志：经 hitl-log 云函数写入云数据库 poems 集合。尽力而为，绝不抛错。 */
export async function logGeneration(payload: GenerationLogPayload): Promise<void> {
  try {
    const app = await getApp();
    await app.callFunction({
      name: 'hitl-log',
      data: { ...payload, provider: 'hunyuan', model: MODEL },
    });
  } catch {
    /* 日志失败不影响主流程 */
  }
}

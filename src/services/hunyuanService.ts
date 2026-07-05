import cloudbase from '@cloudbase/js-sdk';
import type { PoemReference } from '@poetry/core';
import { buildMoodPrompt, parseMoodReply } from './prompts';
import type { GenerationLogPayload } from './aiProvider';

// CloudBase AI 大模型直连（混元）。网关默认禁止匿名用户调用大模型（ACTION_FORBIDDEN），
// 注册用户默认放行，因此用一个固定的应用账号（用户名/密码随 bundle 公开，等同配置值，
// 花费由预付 token 资源包封顶）。文档：https://docs.cloudbase.net/ai/model/web-access
// hy3-preview（混元 HY3）走 cloudbase provider：token 资源包按 provider/模型分桶计费，
// hunyuan-exp 桶未充值会报 EXCEED_TOKEN_QUOTA_LIMIT。实测 hy3 默认不思考、首字 ~2s。
const MODEL = 'hy3-preview';
const PROVIDER = 'cloudbase';

type App = ReturnType<typeof cloudbase.init>;

let appPromise: Promise<App> | null = null;

/** 惰性初始化 + 应用账号登录，全模块共享；失败时清空以便下次调用重试。 */
function getApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const app = cloudbase.init({
        env: import.meta.env.VITE_TCB_ENV_ID,
        accessKey: import.meta.env.VITE_TCB_ACCESS_KEY,
      });
      const { error } = await app.auth().signInWithPassword({
        username: import.meta.env.VITE_TCB_USER,
        password: import.meta.env.VITE_TCB_PASSWORD,
      });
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

/** RAG：经 rag-retrieve 云函数检索知识库（详见 DEPLOY-CLOUDBASE.md）。尽力而为，失败回退无参照生成。 */
export async function retrieveSimilar(text: string, topK = 5): Promise<PoemReference[]> {
  try {
    const app = await getApp();
    const res = await app.callFunction({
      name: 'rag-retrieve',
      data: { text: text.slice(0, 2000), topK },
    });
    const results = (res.result as { results?: PoemReference[] } | undefined)?.results;
    return Array.isArray(results) ? results : [];
  } catch {
    return [];
  }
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

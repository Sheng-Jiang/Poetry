import type { PoemForm, AgenticIteration, PoemReference } from '@poetry/core';

/** 生成完成后各 provider 上报的 HITL 记录（与 Firebase /api/log 的载荷一致）。 */
export interface GenerationLogPayload {
  inputText: string;
  form: PoemForm;
  finalPoem: string;
  fullMarkdown: string;
  iterations: AgenticIteration[];
  totalRounds: number;
  isFullyValid: boolean;
}

/** 每个 AI provider 模块必须导出的运行时接口（结构化校验发生在 load() 的返回类型上）。 */
interface AiProvider {
  generateStream(
    apiKey: string,
    prompt: string,
    onChunk: (accumulated: string) => void
  ): Promise<string>;
  generateContent(apiKey: string, prompt: string): Promise<string>;
  detectMood(apiKey: string, text: string): Promise<string>;
  retrieveSimilar(text: string, topK?: number): Promise<PoemReference[]>;
  logGeneration(payload: GenerationLogPayload): Promise<void>;
}

/** 构建期 provider 开关：`vite --mode cloudbase` 通过 .env.cloudbase 注入 VITE_AI_PROVIDER=hunyuan。 */
export const IS_HUNYUAN = import.meta.env.VITE_AI_PROVIDER === 'hunyuan';

// 动态 import：两种 SDK 各自成 chunk，浏览器只会加载当前 provider 的那一个。
function load(): Promise<AiProvider> {
  return IS_HUNYUAN ? import('./hunyuanService') : import('./geminiService');
}

export async function generateStream(
  apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  return (await load()).generateStream(apiKey, prompt, onChunk);
}

export async function generateContent(apiKey: string, prompt: string): Promise<string> {
  return (await load()).generateContent(apiKey, prompt);
}

export async function detectMood(apiKey: string, text: string): Promise<string> {
  return (await load()).detectMood(apiKey, text);
}

export async function retrieveSimilar(
  text: string,
  topK?: number
): Promise<PoemReference[]> {
  return (await load()).retrieveSimilar(text, topK);
}

export async function logGeneration(payload: GenerationLogPayload): Promise<void> {
  return (await load()).logGeneration(payload);
}

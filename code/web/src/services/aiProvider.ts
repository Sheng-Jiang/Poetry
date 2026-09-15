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

/**
 * AI provider 模块必须导出的运行时接口。
 *
 * 历史：本文件原是「Gemini / 混元」双 provider 的构建期分发器，靠 `VITE_AI_PROVIDER`
 * 切换。混元 Web flavor 已于 2026-08-10 退役，如今只剩 Gemini 一个 provider。
 * 保留这一层的原因有两个，都不是惯性：
 *  1. `load()` 的动态 import 让 `geminiService`（含 @google/genai，约 326 kB）
 *     单独成 chunk，不进首屏包 —— 改成静态 re-export 会让它并入主包。
 *  2. 这个接口仍然对 `geminiService` 的导出形状做编译期校验。
 */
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

// 动态 import：让各 provider 的 SDK 单独成 chunk，不进首屏包（见上方接口注释）。
// VITE_AI_PROVIDER=azure 时加载 azureService，否则默认 geminiService。
function load(): Promise<AiProvider> {
  if (import.meta.env.VITE_AI_PROVIDER === 'azure') return import('./azureService');
  return import('./geminiService');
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

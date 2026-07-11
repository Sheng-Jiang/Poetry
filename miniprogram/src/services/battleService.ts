import Taro from '@tarojs/taro';
import { checkPoem, extractPoem } from '@poetry/core';
import type { PoemForm, PoemReference } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { POETS, type PoetConfig, type ModelId } from './poets';

export interface PoetState {
  poetId: string;
  status: 'idle' | 'retrieving' | 'generating' | 'verifying' | 'fixing' | 'done' | 'failed';
  message: string;
  poem: string;
  isFullyValid: boolean;
  errors: string[];
  rounds: number;
}

export interface PoetResult {
  finalPoem: string;
  fullMarkdown: string;
  isFullyValid: boolean;
  errors: string[];
  rounds: number;
  model: ModelId;
}

async function retrieveSimilar(text: string, author: string, topK = 5): Promise<PoemReference[]> {
  try {
    const res = await Taro.cloud.callFunction({
      name: 'battle-retrieve',
      data: { text, author, topK }
    });
    const data = res.result as { results?: PoemReference[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch (err) {
    console.error('retrieveSimilar failed in miniprogram:', err);
    return [];
  }
}

async function callGenerate(prompt: string, model: ModelId): Promise<string> {
  const res = await Taro.cloud.callFunction({
    name: 'battle-generate',
    data: { prompt, model }
  });
  const data = res.result as { text?: string; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.text ?? '';
}

async function callComplete(prompt: string, model: ModelId): Promise<string> {
  const res = await Taro.cloud.callFunction({
    name: 'battle-complete',
    data: { prompt, model }
  });
  const data = res.result as { text?: string; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.text ?? '';
}

async function logPoetGeneration(
  inputText: string,
  poetName: string,
  model: ModelId,
  form: PoemForm,
  finalPoem: string,
  fullMarkdown: string,
  iterations: any[],
  totalRounds: number,
  isFullyValid: boolean
): Promise<void> {
  try {
    await Taro.cloud.callFunction({
      name: 'battle-log',
      data: {
        inputText,
        provider: 'cloudbase',
        model,
        form,
        finalPoem,
        fullMarkdown,
        iterations,
        totalRounds,
        isFullyValid,
        poet: poetName,
      }
    });
  } catch (err) {
    console.error('logPoetGeneration failed in miniprogram:', err);
  }
}

/**
 * Runs the agentic correction loop for a single poet in the WeChat Poets' Battle.
 */
export async function runPoetGeneration(
  inputText: string,
  poetId: PoetConfig['id'],
  model: ModelId,
  form: PoemForm,
  onProgress: (state: PoetState) => void
): Promise<PoetResult> {
  const poet = POETS.find((p) => p.id === poetId)!;
  const iterations: any[] = [];
  let rounds = 1;

  // --- Step 1: Retrieving RAG references ---
  onProgress({
    poetId,
    status: 'retrieving',
    message: '正在借鉴生平诗作…',
    poem: '',
    isFullyValid: false,
    errors: [],
    rounds: 0,
  });

  const references = await retrieveSimilar(inputText, poet.corpusAuthor);

  // --- Step 2: Generation (Non-streaming for WeChat Cloud Functions) ---
  onProgress({
    poetId,
    status: 'generating',
    message: '正在构思初稿…',
    poem: '',
    isFullyValid: false,
    errors: [],
    rounds: 1,
  });

  const prompt = buildGeneratePrompt(inputText, form, references, poet.personaPrompt);
  let latestMarkdown = '';

  try {
    latestMarkdown = await callGenerate(prompt, model);
    onProgress({
      poetId,
      status: 'generating',
      message: '正在提笔写诗…',
      poem: extractPoem(latestMarkdown),
      isFullyValid: false,
      errors: [],
      rounds: 1,
    });
  } catch (err: any) {
    const errMsg = err.message || '生成失败';
    onProgress({
      poetId,
      status: 'failed',
      message: errMsg,
      poem: '',
      isFullyValid: false,
      errors: [errMsg],
      rounds: 1,
    });
    throw err;
  }

  let currentPoem = extractPoem(latestMarkdown);
  if (!currentPoem) {
    const errText = '未能提取出有效诗句';
    onProgress({
      poetId,
      status: 'failed',
      message: errText,
      poem: '',
      isFullyValid: false,
      errors: [errText],
      rounds: 1,
    });
    throw new Error(errText);
  }

  // --- Step 3: Verify the initial poem ---
  onProgress({
    poetId,
    status: 'verifying',
    message: '正在校对格律声律…',
    poem: currentPoem,
    isFullyValid: false,
    errors: [],
    rounds: 1,
  });

  let checkResult = checkPoem(currentPoem);
  iterations.push({
    round: 1,
    poem: currentPoem,
    errors: [...checkResult.errors],
    isValid: checkResult.isValid,
  });

  if (checkResult.isValid) {
    onProgress({
      poetId,
      status: 'done',
      message: '✅ 格律完美！已写就。',
      poem: currentPoem,
      isFullyValid: true,
      errors: [],
      rounds: 1,
    });
    await logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, 1, true);
    return {
      finalPoem: currentPoem,
      fullMarkdown: latestMarkdown,
      isFullyValid: true,
      errors: [],
      rounds: 1,
      model,
    };
  }

  // --- Step 4: Local Agentic correction loops (up to 2 retries) ---
  const MAX_RETRIES = 2;
  for (let round = 2; round <= MAX_RETRIES + 1; round++) {
    rounds = round;
    onProgress({
      poetId,
      status: 'fixing',
      message: `校对有 ${checkResult.errors.length} 处出律，正在润色修正…`,
      poem: currentPoem,
      isFullyValid: false,
      errors: [...checkResult.errors],
      rounds: round,
    });

    const correctionPrompt = buildCorrectionPrompt(currentPoem, checkResult.errors, form, round);

    try {
      latestMarkdown = await callComplete(correctionPrompt, model);
    } catch (err: any) {
      const errMsg = err.message || '修正失败';
      onProgress({
        poetId,
        status: 'failed',
        message: errMsg,
        poem: currentPoem,
        isFullyValid: false,
        errors: [errMsg],
        rounds: round,
      });
      throw err;
    }

    const corrected = extractPoem(latestMarkdown);
    if (!corrected) {
      iterations.push({
        round,
        poem: currentPoem,
        errors: ['修改格式异常'],
        isValid: false,
      });
      continue;
    }

    currentPoem = corrected;

    onProgress({
      poetId,
      status: 'verifying',
      message: `重新校验修正后的诗句…`,
      poem: currentPoem,
      isFullyValid: false,
      errors: [],
      rounds: round,
    });

    checkResult = checkPoem(currentPoem);
    iterations.push({
      round,
      poem: currentPoem,
      errors: [...checkResult.errors],
      isValid: checkResult.isValid,
    });

    if (checkResult.isValid) {
      onProgress({
        poetId,
        status: 'done',
        message: `✅ 第 ${round} 轮修正完成，格律符合！`,
        poem: currentPoem,
        isFullyValid: true,
        errors: [],
        rounds: round,
      });
      await logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, round, true);
      return {
        finalPoem: currentPoem,
        fullMarkdown: latestMarkdown,
        isFullyValid: true,
        errors: [],
        rounds: round,
        model,
      };
    }
  }

  // All retries exhausted, return best attempt (fewest errors)
  const bestIteration = iterations.reduce((a, b) =>
    a.errors.length <= b.errors.length ? a : b
  );

  onProgress({
    poetId,
    status: 'done',
    message: `第 ${rounds} 轮润色完毕（出律已调至最少）。`,
    poem: bestIteration.poem,
    isFullyValid: false,
    errors: [...bestIteration.errors],
    rounds: iterations.length,
  });

  await logPoetGeneration(
    inputText,
    poet.name,
    model,
    form,
    bestIteration.poem,
    latestMarkdown,
    iterations,
    iterations.length,
    false
  );

  return {
    finalPoem: bestIteration.poem,
    fullMarkdown: latestMarkdown,
    isFullyValid: false,
    errors: [...bestIteration.errors],
    rounds: iterations.length,
    model,
  };
}

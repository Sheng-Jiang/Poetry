import { checkPoem, extractPoem } from '@poetry/core';
import type { PoemForm, PoemReference } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { POETS, assignAzureModels, type PoetConfig } from './poets';

const API_BASE = '/api';

export type BattleProvider = 'gemini' | 'hunyuan' | string;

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
  provider: BattleProvider;
}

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

async function retrieveSimilar(text: string, author: string, topK = 5): Promise<PoemReference[]> {
  try {
    const res = await fetch(`${API_BASE}/retrieve`, {
      method: 'POST',
      headers: proxyHeaders(),
      body: JSON.stringify({ text, author, topK }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: PoemReference[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

async function fetchStream(
  prompt: string,
  provider: BattleProvider,
  onChunk: (chunk: string) => void
): Promise<string> {
  const isAzure = import.meta.env.VITE_AI_PROVIDER === 'azure';
  const body = isAzure
    ? { prompt, deployment: provider }
    : { prompt, provider };

  const res = await fetch(`${API_BASE}/generate`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    throw new Error(`生成失败: HTTP ${res.status}`);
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

async function fetchComplete(prompt: string, provider: BattleProvider): Promise<string> {
  const isAzure = import.meta.env.VITE_AI_PROVIDER === 'azure';
  const body = isAzure
    ? { prompt, deployment: provider }
    : { prompt, provider };

  const res = await fetch(`${API_BASE}/complete`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`修正失败: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { text?: string };
  return data.text ?? '';
}

async function logPoetGeneration(
  inputText: string,
  poetName: string,
  provider: string,
  form: PoemForm,
  finalPoem: string,
  fullMarkdown: string,
  iterations: any[],
  totalRounds: number,
  isFullyValid: boolean
): Promise<void> {
  try {
    await fetch(`${API_BASE}/log`, {
      method: 'POST',
      headers: proxyHeaders(),
      body: JSON.stringify({
        inputText,
        provider,
        form,
        finalPoem,
        fullMarkdown,
        iterations,
        totalRounds,
        isFullyValid,
        poet: poetName,
      }),
    });
  } catch {
    // Swallow logging errors
  }
}

/**
 * Runs the agentic correction loop for a single poet in the Poets' Battle.
 */
export async function runPoetGeneration(
  inputText: string,
  poetId: 'libai' | 'baijuyi' | 'liqingzhao' | 'sushi',
  provider: BattleProvider,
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

  // --- Step 2: Streaming initial generation ---
  onProgress({
    poetId,
    status: 'generating',
    message: '正在构思初稿…',
    poem: '',
    isFullyValid: false,
    errors: [],
    rounds: 1,
  });

  // Prepend persona config to prompts
  const prompt = buildGeneratePrompt(inputText, form, references, poet.personaPrompt);
  let latestMarkdown = '';

  try {
    latestMarkdown = await fetchStream(prompt, provider, (accumulated) => {
      const extracted = extractPoem(accumulated);
      onProgress({
        poetId,
        status: 'generating',
        message: '正在提笔写诗…',
        poem: extracted,
        isFullyValid: false,
        errors: [],
        rounds: 1,
      });
    });
  } catch (err: any) {
    onProgress({
      poetId,
      status: 'failed',
      message: err.message || '生成失败',
      poem: '',
      isFullyValid: false,
      errors: [err.message || '生成失败'],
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
    await logPoetGeneration(inputText, poet.name, provider, form, currentPoem, latestMarkdown, iterations, 1, true);
    return {
      finalPoem: currentPoem,
      fullMarkdown: latestMarkdown,
      isFullyValid: true,
      errors: [],
      rounds: 1,
      provider,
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
      latestMarkdown = await fetchComplete(correctionPrompt, provider);
    } catch (err: any) {
      onProgress({
        poetId,
        status: 'failed',
        message: err.message || '修正失败',
        poem: currentPoem,
        isFullyValid: false,
        errors: [err.message || '修正失败'],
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
      await logPoetGeneration(inputText, poet.name, provider, form, currentPoem, latestMarkdown, iterations, round, true);
      return {
        finalPoem: currentPoem,
        fullMarkdown: latestMarkdown,
        isFullyValid: true,
        errors: [],
        rounds: round,
        provider,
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
    provider,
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
    provider,
  };
}

/**
 * Assigns providers to the poets by shuffling into a 2-2 split.
 */
export function assignProviders(): Record<PoetConfig['id'], BattleProvider> {
  if (import.meta.env.VITE_AI_PROVIDER === 'azure') {
    return assignAzureModels();
  }
  const ids: PoetConfig['id'][] = ['libai', 'baijuyi', 'liqingzhao', 'sushi'];
  
  // Shuffle ids randomly
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }

  // Assign first 2 to gemini, next 2 to hunyuan
  return {
    [ids[0]]: 'gemini',
    [ids[1]]: 'gemini',
    [ids[2]]: 'hunyuan',
    [ids[3]]: 'hunyuan'
  } as Record<PoetConfig['id'], BattleProvider>;
}

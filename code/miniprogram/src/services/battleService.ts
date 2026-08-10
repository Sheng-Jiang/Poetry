import Taro from '@tarojs/taro';
import cloudbase from '@cloudbase/js-sdk';
import adapter from '@cloudbase/adapter-wx_mp';
import { checkPoem, extractPoem } from '@poetry/core';
import type { PoemForm, PoemReference } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { POETS, type PoetConfig, type ModelId } from './poets';

// 注册微信小程序适配器，供 CloudBase SDK 发起 HTTP 网络请求
cloudbase.useAdapters(adapter);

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

export interface BattleHistorySummary {
  battleId: string;
  inputText: string;
  createdAt: number;
  poets: { poet: string; isFullyValid: boolean }[];
}

export interface BattleHistoryPoem {
  poet: string;
  model: ModelId;
  finalPoem: string;
  fullMarkdown: string;
  isFullyValid: boolean;
}

export interface BattleHistoryDetail {
  battleId: string;
  inputText: string;
  form: PoemForm;
  poets: BattleHistoryPoem[];
}

const ENV_ID = 'poetry-d1gtn4dqt7cf6c57b';
const ACCESS_KEY = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJpc3MiOiJodHRwczovL3BvZXRyeS1kMWd0bjRkcXQ3Y2Y2YzU3Yi5hcC1zaGFuZ2hhaS50Y2ItYXBpLnRlbmNlbnRjbG91ZGFwaS5jb20iLCJzdWIiOiJhbm9uIiwiYXVkIjoicG9ldHJ5LWQxZ3RuNGRxdDdjZjZjNTdiIiwiZXhwIjo0MDg2OTQ1MTg4LCJpYXQiOjE3ODMyNjE5ODgsIm5vbmNlIjoieUtaaE53dlhRSFNIMXYzczhBQ1RldyIsImF0X2hhc2giOiJ5S1poTnd2WFFIU0gxdjNzOEFDVGV3IiwibmFtZSI6IkFub255bW91cyIsInNjb3BlIjoiYW5vbnltb3VzIiwicHJvamVjdF9pZCI6InBvZXRyeS1kMWd0bjRkcXQ3Y2Y2YzU3YiIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJ1c2VyX3R5cGUiOiIiLCJjbGllbnRfdHlwZSI6ImNsaWVudF91c2VyIiwiaXNfc3lzdGVtX2FkbWluIjpmYWxzZX0.UE4Pk_c3lvQPjsNZ4FHChjPz2KnuS216MetiNtwCaOQJNL36IsJtCTLLbvuUDtuAwqqCBY4x8G4pJ3UO1B0mwvsxxxdKbkmt3iandSlxkMRFccR9gJSdsjwzbGK7y-MyTYwcsPjfqxAqySLvNaut9suI6OqQGhBsb1XGV_yfwYErDkbkdiGcukJTDyVTLQD0juYaLvmuuMVG5UQYqSW1NzLPxRYu49nuRFDnFKSOT3ZSKJzFLJ4mAgw1sevt8Clm5Tw5kDLNuu-OXebQGum3bK4WQm3QbghgWReoYTqm032NFEGZ95Kv-ytyU0T5xJaCY6q0n4_iW83gwLJJxmrsuw';
const TCB_USER = 'poetry-app';
const TCB_PASSWORD = 'z!z3dwUwT-a4A6L';

type App = ReturnType<typeof cloudbase.init>;
let appPromise: Promise<App> | null = null;

// 网络层失败（如域名未加白）抛出的是普通对象而非 Error，String() 会得到
// "[object Object]" 而丢掉 errMsg，故统一走 JSON 序列化并对循环引用兜底。
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, Object.getOwnPropertyNames(Object(value)));
  } catch {
    return String(value);
  }
}

function getApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const app = cloudbase.init({
        env: ENV_ID,
        accessKey: ACCESS_KEY,
        // 默认请求超时明显短于云函数本身的 130s 上限：诗作生成/校对耗时可达一分钟以上，
        // 短超时会导致客户端在服务端已经成功返回之前就先行放弃，误报"生成失败"。
        timeout: 120000,
      });
      const { error } = await app.auth().signInWithPassword({
        username: TCB_USER,
        password: TCB_PASSWORD,
      });
      // CloudBase 的 AuthError message 通常为空，而 helpMessage 在无法归类时会退化成
      // 一段与具体故障无关的通用兜底文案（SDK 里 switch 的 default 分支）。若按
      // message || helpMessage 的优先级取值，就会永远拿到那段通用文案，把真正能定位
      // 问题的 category/code 挤掉——故这里把各字段全部拼出，并附原始对象兜底。
      if (error) {
        const e = error as Record<string, unknown>;
        const detail = [
          e.category && `category=${String(e.category)}`,
          e.code && `code=${String(e.code)}`,
          e.error && `error=${String(e.error)}`,
          e.error_description && `desc=${String(e.error_description)}`,
          e.message && `message=${String(e.message)}`,
          `raw=${safeJson(error)}`,
        ]
          .filter(Boolean)
          .join(' | ');
        throw new Error(detail);
      }
      return app;
    })().catch((err: unknown) => {
      appPromise = null;
      const detail = err instanceof Error ? err.message : safeJson(err);
      console.error('[CloudBase init] 原始错误对象:', err);
      throw new Error(`CloudBase 初始化失败: ${detail}`);
    });
  }
  return appPromise;
}

const CLIENT_ID_KEY = 'poetry_client_id';

// 由于所有安装共用同一个 CloudBase 登录态，context.OPENID 无法区分真实用户，
// 改为客户端自持一个持久化的匿名 ID，供后端按用户维度限流与归因日志。
function clientId(): string {
  let id = Taro.getStorageSync(CLIENT_ID_KEY) as string;
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    Taro.setStorageSync(CLIENT_ID_KEY, id);
  }
  return id;
}

/** 每次开始一场比拼时生成一个新 ID，用于把同一场对局里 4 位诗人的 battle_poems 记录关联起来。 */
export function generateBattleId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// 云函数崩溃/未部署/冷启动失败时 res.result 可能整体缺失（而非 { error } 结构化返回），
// 此时改用 SDK 顶层的 errMsg/requestId 兜底，避免解构 undefined 崩溃且不可诊断。
function resultOf<T>(res: { result?: T; errMsg?: string; requestId?: string }, fnName: string): T {
  if (res.result === undefined) {
    throw new Error(`${fnName} 调用失败: ${res.errMsg || '云函数未返回结果，可能尚未部署或冷启动崩溃'}`);
  }
  return res.result;
}

async function retrieveSimilar(text: string, author: string, topK = 5): Promise<PoemReference[]> {
  try {
    const app = await getApp();
    const res = await app.callFunction({
      name: 'battle-retrieve',
      data: { text, author, topK }
    });
    const data = resultOf(res, 'battle-retrieve') as { results?: PoemReference[] };
    return Array.isArray(data.results) ? data.results : [];
  } catch (err) {
    console.error('retrieveSimilar failed in miniprogram:', err);
    return [];
  }
}

async function callGenerate(prompt: string, model: ModelId): Promise<string> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-generate',
    data: { prompt, model, clientId: clientId() }
  });
  const data = resultOf(res, 'battle-generate') as { text?: string; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.text ?? '';
}

async function callComplete(prompt: string, model: ModelId): Promise<string> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-complete',
    data: { prompt, model, clientId: clientId() }
  });
  const data = resultOf(res, 'battle-complete') as { text?: string; error?: string };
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
  isFullyValid: boolean,
  battleId: string
): Promise<void> {
  try {
    const app = await getApp();
    await app.callFunction({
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
        clientId: clientId(),
        battleId,
      }
    });
  } catch (err) {
    console.error('logPoetGeneration failed in miniprogram:', err);
  }
}

export async function fetchHistoryList(): Promise<BattleHistorySummary[]> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'list', clientId: clientId() }
  });
  const data = resultOf(res, 'battle-history') as { battles?: BattleHistorySummary[]; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return Array.isArray(data.battles) ? data.battles : [];
}

export async function fetchHistoryDetail(battleId: string): Promise<BattleHistoryDetail> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'detail', clientId: clientId(), battleId }
  });
  const data = resultOf(res, 'battle-history') as { battle?: BattleHistoryDetail; error?: string };
  if (data.error || !data.battle) {
    throw new Error(data.error || '未找到该记录');
  }
  return data.battle;
}

export async function deleteHistoryBattle(battleId: string): Promise<void> {
  const app = await getApp();
  const res = await app.callFunction({
    name: 'battle-history',
    data: { action: 'delete', clientId: clientId(), battleId }
  });
  const data = resultOf(res, 'battle-history') as { ok?: boolean; error?: string };
  if (data.error) {
    throw new Error(data.error);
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
  battleId: string,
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
    throw new Error(errMsg);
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
    void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, 1, true, battleId);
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
      throw new Error(errMsg);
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
      void logPoetGeneration(inputText, poet.name, model, form, currentPoem, latestMarkdown, iterations, round, true, battleId);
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

  void logPoetGeneration(
    inputText,
    poet.name,
    model,
    form,
    bestIteration.poem,
    latestMarkdown,
    iterations,
    iterations.length,
    false,
    battleId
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

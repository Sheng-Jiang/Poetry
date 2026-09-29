/**
 * battle-generate — Streaming-capable LLM relay for 诗人大比拼.
 *
 * 经由腾讯云 TokenHub 统一网关（tokenhub.tencentmaas.com）以 OpenAI 兼容协议
 * 路由至 4 个模型：hy3（混元）/ qwen3.5-plus（通义）/
 * deepseek-v4-pro-202606（DeepSeek）/ glm-5.2（智谱）。
 *
 * Rate-limited per OPENID (150 calls/day) via CloudBase database.
 * API key sourced from function environment variables.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

const DAILY_LIMIT = 150;

const TOKENHUB_BASE_URL = process.env.TOKENHUB_BASE_URL || 'https://tokenhub.tencentmaas.com/v1';

// 四个模型默认都开启思维链，关闭后延迟降一个数量级、输出质量不受影响。
// 2026-09-29 直连网关实测（同一首七绝 prompt，wall / reasoning 字符 / tokens）：
//   hy3      默认 47.0s /  5008 / 4347   →  关闭 2.2s / 0 / 108
//   deepseek 默认 37.7s /  1824 / 1652   →  关闭 2.9s / 0 /  64
// 关闭思考的参数各家不同、不能互换，写错会静默失效：
//   hy3 / glm-5.2 / deepseek 认 `thinking.type`；qwen3.5-plus 认 `enable_thinking`。
// 反过来用的代价不一样 —— hy3 只是忽略 `enable_thinking`（照常慢），但 deepseek
// 收到 `enable_thinking:false` 会**大幅加重**思考（实测 188.6s / 11109 字符），
// 所以 deepseek 只能写 `thinking.type`。
const MODEL_ROUTES = {
  'hy3': { envKey: 'TOKENHUB_API_KEY', baseUrl: TOKENHUB_BASE_URL, extraBody: { thinking: { type: 'disabled' } } },
  'qwen3.5-plus': { envKey: 'TOKENHUB_API_KEY', baseUrl: TOKENHUB_BASE_URL, extraBody: { enable_thinking: false } },
  'deepseek-v4-pro-202606': { envKey: 'TOKENHUB_API_KEY', baseUrl: TOKENHUB_BASE_URL, extraBody: { thinking: { type: 'disabled' } } },
  'glm-5.2': { envKey: 'TOKENHUB_API_KEY', baseUrl: TOKENHUB_BASE_URL, extraBody: { thinking: { type: 'disabled' } } },
};

/**
 * Check and increment per-OPENID daily call budget.
 * Returns true if the call is allowed.
 */
async function checkBudget(openId) {
  const day = new Date().toISOString().slice(0, 10);
  const docId = `${openId}_${day}`;
  const ref = db.collection('battle_rate_limits').doc(docId);

  try {
    const { data } = await ref.get();
    if (data.length > 0) {
      const count = data[0].count || 0;
      if (count >= DAILY_LIMIT) return false;
      await ref.update({ count: db.command.inc(1), updatedAt: new Date() });
    } else {
      await db.collection('battle_rate_limits').add({
        _id: docId,
        count: 1,
        day,
        updatedAt: new Date(),
      });
    }
    return true;
  } catch (err) {
    // If the doc doesn't exist, create it
    if (err.code === 'DATABASE_DOCUMENT_NOT_EXIST' || err.errCode === -1) {
      try {
        await db.collection('battle_rate_limits').add({
          _id: docId,
          count: 1,
          day,
          updatedAt: new Date(),
        });
        return true;
      } catch {
        return true; // Allow on budget-check failure (fail-open for UX)
      }
    }
    return true; // Fail-open: don't block users on budget infrastructure issues
  }
}

/**
 * SCF 沙箱环境下 AbortSignal.timeout() 并不总能可靠中止 fetch()——曾实测出现请求
 * 挂到云函数自身 130s 硬超时被平台强杀、而不是被这里的 signal 提前中止的情况。
 * 用 Promise.race 兜底：无论底层 fetch 是否真正响应 abort，都保证在 ms 后拿回控制权。
 */
function raceTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`请求超过 ${ms}ms 未响应`);
      err.name = 'TimeoutError';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Robust fetch with exponential backoff retry for 429 / 5xx.
 * buildOptions() 每次重试都要重新调用——AbortSignal.timeout() 从创建时刻起计时，
 * 若在外层只创建一次并跨重试复用，慢请求耗尽首次超时后，后续重试会立即因同一个
 * 已过期的 signal 而失败，重试形同虚设。
 */
async function fetchWithRetry(url, buildOptions, retries = 2, delay = 1500, timeoutMs = 100000) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await raceTimeout(fetch(url, buildOptions()), timeoutMs);
      if ((res.status === 429 || res.status >= 500) && i < retries) {
        console.warn(`LLM API: HTTP ${res.status}, retrying in ${delay}ms (attempt ${i + 1})...`);
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      return res;
    } catch (err) {
      // 超时通常说明模型生成本身较慢，同预算重试大概率再次超时，直接失败更快，
      // 避免在单次云函数调用的时间上限内被无谓的重试耗尽。
      if (i === retries || err.name === 'TimeoutError') throw err;
      console.warn(`LLM API network error: ${err}, retrying in ${delay}ms (attempt ${i + 1})...`);
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  throw new Error('LLM API 重试次数耗尽');
}

exports.main = async (event, context) => {
  const { prompt, model, clientId } = event;
  if (!prompt || typeof prompt !== 'string') {
    return { error: '缺少 prompt' };
  }

  const route = MODEL_ROUTES[model];
  if (!route) {
    return { error: `不支持的模型: ${model}` };
  }

  const openId =
    (typeof clientId === 'string' && clientId.slice(0, 128)) ||
    (context && context.OPENID) ||
    'anonymous';
  const allowed = await checkBudget(openId);
  if (!allowed) {
    return { error: '今日生成次数已达上限，请明日再来。' };
  }

  const apiKey = process.env[route.envKey];
  if (!apiKey) {
    return { error: `模型 ${model} 的 API Key 未配置` };
  }

  try {
    const res = await fetchWithRetry(
      `${route.baseUrl}/chat/completions`,
      () => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          stream: false,
          ...(route.extraBody || {}),
        }),
        // 单次预算留够到函数超时前，超时不重试（见 fetchWithRetry 注释）
        signal: AbortSignal.timeout(110000),
      })
    );

    if (!res.ok) {
      const errText = await res.text();
      console.error(`LLM API error (${model}): HTTP ${res.status} - ${errText}`);
      return { error: `LLM API 错误: HTTP ${res.status}` };
    }

    const data = await res.json();
    const text = data.choices?.[0]?.message?.content ?? '';
    return { text };
  } catch (err) {
    console.error(`LLM generation failed (${model}):`, err);
    return { error: `生成失败: ${err.message || String(err)}` };
  }
};

/**
 * battle-generate — Streaming-capable LLM relay for 诗人大比拼.
 *
 * Routes to one of 4 Chinese LLMs via OpenAI-compatible chat completions:
 *   - hunyuan-turbos-latest → Tencent Hunyuan domestic API
 *   - qwen-plus / deepseek-chat / glm-4-flash → Tencent MaaS marketplace
 *
 * Rate-limited per OPENID (150 calls/day) via CloudBase database.
 * API keys sourced from function environment variables.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

const DAILY_LIMIT = 150;

const MODEL_ROUTES = {
  'hunyuan-turbos-latest': {
    envKey: 'HUNYUAN_API_KEY',
    baseUrl: process.env.HUNYUAN_BASE_URL || 'https://api.hunyuan.cloud.tencent.com/v1',
  },
  'qwen-plus': {
    envKey: 'MAAS_API_KEY',
    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1',
  },
  'deepseek-chat': {
    envKey: 'MAAS_API_KEY',
    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1',
  },
  'glm-4-flash': {
    envKey: 'MAAS_API_KEY',
    baseUrl: process.env.MAAS_BASE_URL || 'https://api.lkeap.cloud.tencent.com/v1',
  },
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
 * Robust fetch with exponential backoff retry for 429 / 5xx.
 */
async function fetchWithRetry(url, options, retries = 2, delay = 1500) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, options);
      if ((res.status === 429 || res.status >= 500) && i < retries) {
        console.warn(`LLM API: HTTP ${res.status}, retrying in ${delay}ms (attempt ${i + 1})...`);
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      return res;
    } catch (err) {
      if (i === retries) throw err;
      console.warn(`LLM API network error: ${err}, retrying in ${delay}ms (attempt ${i + 1})...`);
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  throw new Error('LLM API 重试次数耗尽');
}

exports.main = async (event, context) => {
  const { prompt, model } = event;
  if (!prompt || typeof prompt !== 'string') {
    return { error: '缺少 prompt' };
  }

  const route = MODEL_ROUTES[model];
  if (!route) {
    return { error: `不支持的模型: ${model}` };
  }

  const openId = (context && context.OPENID) || 'anonymous';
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
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          stream: false,
        }),
        signal: AbortSignal.timeout(90000),
      }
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

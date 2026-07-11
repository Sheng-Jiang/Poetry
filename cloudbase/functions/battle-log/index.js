/**
 * battle-log — HITL logging cloud function for 诗人大比拼.
 *
 * Saves a generation record with iterations to the battle_poems collection,
 * tagged with the user's WeChat OPENID.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

exports.main = async (event, context) => {
  const clientId = typeof event.clientId === 'string' ? event.clientId.slice(0, 128) : '';
  const openId = clientId || (context && context.OPENID) || 'anonymous';
  const {
    inputText,
    provider,
    model,
    form,
    finalPoem,
    fullMarkdown,
    iterations,
    totalRounds,
    isFullyValid,
    poet,
  } = event;

  try {
    await db.collection('battle_poems').add({
      openId,
      provider: typeof provider === 'string' ? provider.slice(0, 64) : '',
      model: typeof model === 'string' ? model.slice(0, 64) : '',
      inputText: typeof inputText === 'string' ? inputText.slice(0, 4000) : '',
      form: typeof form === 'string' ? form : '',
      finalPoem: typeof finalPoem === 'string' ? finalPoem.slice(0, 2000) : '',
      fullMarkdown: typeof fullMarkdown === 'string' ? fullMarkdown.slice(0, 16000) : '',
      iterations: Array.isArray(iterations) ? iterations.slice(0, 10) : [],
      totalRounds: typeof totalRounds === 'number' ? totalRounds : 0,
      isFullyValid: isFullyValid === true,
      poet: typeof poet === 'string' ? poet.slice(0, 64) : '',
      createdAt: new Date(),
    });
    return { ok: true };
  } catch (err) {
    console.error('HITL logging failed for battle:', err);
    return { error: `日志记录失败: ${err.message || String(err)}` };
  }
};

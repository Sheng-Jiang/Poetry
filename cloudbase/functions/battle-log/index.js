/**
 * battle-log — HITL logging cloud function for 诗人大比拼.
 *
 * Saves a generation record with iterations to the battle_poems collection,
 * tagged with the user's WeChat OPENID.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

const MAX_BATTLES = 30;

/**
 * 按 openId 保留最近 30 场对局（每场最多 4 条诗人记录）。best-effort：失败只记日志，
 * 不影响本次日志写入本身是否成功（与 battle-generate 的 checkBudget 一样是 fail-open）。
 * 不用 orderBy——CloudBase 数据库对 where+orderBy 的复合查询是否要求建索引未经验证，
 * 200 条以内的数组在内存里按 createdAt 排序足够便宜，直接绕开这个不确定性。
 */
async function trimOldBattles(openId) {
  try {
    const { data } = await db.collection('battle_poems').where({ openId }).limit(200).get();
    data.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const seen = new Set();
    const battleIdsInOrder = [];
    for (const doc of data) {
      if (doc.battleId && !seen.has(doc.battleId)) {
        seen.add(doc.battleId);
        battleIdsInOrder.push(doc.battleId);
      }
    }

    if (battleIdsInOrder.length <= MAX_BATTLES) return;

    const staleBattleIds = battleIdsInOrder.slice(MAX_BATTLES);
    for (const battleId of staleBattleIds) {
      await db.collection('battle_poems').where({ openId, battleId }).remove();
    }
  } catch (err) {
    console.error('battle_poems 历史记录清理失败:', err);
  }
}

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
    battleId,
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
      battleId: typeof battleId === 'string' ? battleId.slice(0, 128) : '',
      createdAt: new Date(),
    });
    await trimOldBattles(openId);
    return { ok: true };
  } catch (err) {
    console.error('HITL logging failed for battle:', err);
    return { error: `日志记录失败: ${err.message || String(err)}` };
  }
};

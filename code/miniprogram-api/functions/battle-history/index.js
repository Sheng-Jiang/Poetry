/**
 * battle-history — list/detail/delete for a user's own 诗人大比拼 battle_poems records.
 *
 * Scoped entirely by clientId (self-reported, same trust model as battle_rate_limits — see
 * battleService.ts's clientId() comment). No real per-user auth exists in this app.
 */

const tcb = require('@cloudbase/node-sdk');
const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

async function fetchOpenIdDocs(openId) {
  // 排序交给数据库端的 orderBy，理由同 battle-log 的 trimOldBattles：limit 之前若不排序，
  // 超过 200 条记录的账号可能拿到的根本不是最近 200 条。注意此处的降级路径与
  // trimOldBattles 不同：trimOldBattles 是尽力而为的清理，失败即静默跳过；这里的
  // orderBy 若因缺索引而抛错，会被调用方（listBattles/battleDetail）的 try/catch
  // 捕获并返回 { error }，前端会展示"获取历史失败"及重试按钮，而不是静默无操作。
  const { data } = await db.collection('battle_poems')
    .where({ openId })
    .orderBy('createdAt', 'desc')
    .limit(200)
    .get();
  return data;
}

async function listBattles(openId) {
  try {
    const docs = await fetchOpenIdDocs(openId);
    const battles = new Map();

    for (const doc of docs) {
      if (!doc.battleId) continue; // 本功能上线前写入的记录没有 battleId，不纳入历史
      if (!battles.has(doc.battleId)) {
        battles.set(doc.battleId, {
          battleId: doc.battleId,
          inputText: doc.inputText || '',
          createdAt: new Date(doc.createdAt).getTime(),
          poets: [],
        });
      }
      battles.get(doc.battleId).poets.push({
        poet: doc.poet || '',
        isFullyValid: doc.isFullyValid === true,
      });
    }

    return { battles: Array.from(battles.values()) };
  } catch (err) {
    console.error('battle-history list failed:', err);
    return { error: `获取历史失败: ${err.message || String(err)}` };
  }
}

async function battleDetail(openId, battleId) {
  if (typeof battleId !== 'string' || !battleId) {
    return { error: '缺少 battleId' };
  }
  try {
    const { data } = await db.collection('battle_poems').where({ openId, battleId }).get();
    if (data.length === 0) {
      return { error: '未找到该记录' };
    }
    return {
      battle: {
        battleId,
        inputText: data[0].inputText || '',
        form: data[0].form || '',
        poets: data.map((doc) => ({
          poet: doc.poet || '',
          model: doc.model || '',
          finalPoem: doc.finalPoem || '',
          fullMarkdown: doc.fullMarkdown || '',
          isFullyValid: doc.isFullyValid === true,
        })),
      },
    };
  } catch (err) {
    console.error('battle-history detail failed:', err);
    return { error: `获取详情失败: ${err.message || String(err)}` };
  }
}

async function deleteBattle(openId, battleId) {
  if (typeof battleId !== 'string' || !battleId) {
    return { error: '缺少 battleId' };
  }
  try {
    // openId 一并作为删除条件，防止靠猜 battleId 删除别人的记录。
    await db.collection('battle_poems').where({ openId, battleId }).remove();
    return { ok: true };
  } catch (err) {
    console.error('battle-history delete failed:', err);
    return { error: `删除失败: ${err.message || String(err)}` };
  }
}

exports.main = async (event, context) => {
  const clientId = typeof event.clientId === 'string' ? event.clientId.slice(0, 128) : '';
  const openId = clientId || (context && context.OPENID) || 'anonymous';
  const { action, battleId } = event;

  if (action === 'list') return listBattles(openId);
  if (action === 'detail') return battleDetail(openId, battleId);
  if (action === 'delete') return deleteBattle(openId, battleId);
  return { error: `未知操作: ${action}` };
};

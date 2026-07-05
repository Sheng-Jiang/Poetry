const tcb = require('@cloudbase/node-sdk');

const app = tcb.init({ env: tcb.SYMBOL_CURRENT_ENV });
const db = app.database();

// HITL 日志：客户端经 callFunction 上报，Admin SDK 绕过安全规则写入 poems 集合。
// 字段截断与 Firebase 侧 functions/src/index.ts 的 handleLog 保持一致。
exports.main = async (event) => {
  const b = event || {};
  // CLI 调用（如 tcb fn invoke 冒烟测试）没有终端用户登录态，getUserInfo 可能抛错——降级为空 uid。
  let uid = '';
  try {
    uid = app.auth().getUserInfo().uid || '';
  } catch {
    /* 无登录态时以匿名身份记录 */
  }
  await db.collection('poems').add({
    clientId: uid,
    provider: typeof b.provider === 'string' ? b.provider.slice(0, 64) : '',
    model: typeof b.model === 'string' ? b.model.slice(0, 64) : '',
    inputText: typeof b.inputText === 'string' ? b.inputText.slice(0, 4000) : '',
    form: typeof b.form === 'string' ? b.form : '',
    finalPoem: typeof b.finalPoem === 'string' ? b.finalPoem.slice(0, 2000) : '',
    fullMarkdown:
      typeof b.fullMarkdown === 'string' ? b.fullMarkdown.slice(0, 16000) : '',
    iterations: Array.isArray(b.iterations) ? b.iterations.slice(0, 10) : [],
    totalRounds: typeof b.totalRounds === 'number' ? b.totalRounds : 0,
    isFullyValid: b.isFullyValid === true,
    createdAt: db.serverDate(),
  });
  return { ok: true };
};

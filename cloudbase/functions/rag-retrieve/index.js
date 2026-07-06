// 知识库检索中继：knowledge 资源对客户端一律 ACTION_FORBIDDEN（与 ai 资源不同），
// 由本函数持管理端 API Key 代查。KB_API_KEY/KB_NAME 来自函数环境变量
// （cloudbaserc {{env.*}} ← gitignored .env），绝不入仓库。
// 无调用方鉴权：站点访客本就全员 poetry-app 登录态，uid 校验留待小程序阶段。
const ENV_ID = process.env.TCB_ENV || process.env.SCF_NAMESPACE;

// "## 静夜思 · 李白（唐）\n\n床前明月光，……" → PoemReference（契约见 buildKbFiles.ts）
function parseChunk(raw, source) {
  const text = String(raw || '').trim();
  const m = text.match(/^#{1,6}\s*(.+?)\s*·\s*(.+?)（(.+?)）\s*\n+([\s\S]+)$/);
  if (!m) {
    return { text: text.replace(/\s+/g, '').slice(0, 200), title: '', author: '', dynasty: '', source };
  }
  return {
    text: m[4].replace(/\s+/g, '').slice(0, 200),
    title: m[1],
    author: m[2],
    dynasty: m[3],
    source,
  };
}
exports._parseChunk = parseChunk; // 仅供 cloudbase/scripts/testRagParse.js 断言

exports.main = async (event) => {
  const b = event || {};
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, 2000) : '';
  const topKRaw = Number(b.topK);
  const limit = Number.isFinite(topKRaw) ? Math.min(Math.max(1, topKRaw), 10) : 5;
  if (!text) return { results: [] };
  try {
    const res = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/knowledge/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.KB_API_KEY}`,
      },
      body: JSON.stringify({
        collectionView: process.env.KB_NAME,
        search: { content: text, limit },
      }),
    });
    const data = await res.json();
    // 网关可能 HTTP 200 + code 字段报错，两者都要判
    if (!res.ok || data.code) {
      console.error('knowledge search 失败:', res.status, JSON.stringify(data).slice(0, 500));
      return { results: [] };
    }
    // 【实测对齐，见 DEPLOY-CLOUDBASE.md「已探明的 API 结构」】
    // chunk 数组路径 data.data.documents；正文 documents[i].data.text；
    // 来源文件名用 documentSet.fileTitle（人类可读的原始文件名），
    // 不用 documentSet.documentSetName（控制台生成的内部随机文件名）。
    const docs = (data.data && data.data.documents) || [];
    const results = docs.slice(0, limit).map((d) => {
      const fileTitle = (d.documentSet && d.documentSet.fileTitle) || '';
      const ref = parseChunk((d.data && d.data.text) || '', fileTitle.replace(/\.md$/, ''));
      const score = Number(d.score);
      if (Number.isFinite(score)) ref.distance = 1 - score; // 相似度→距离，与 Gemini 侧 COSINE 距离同向
      return ref;
    });
    return { results };
  } catch (err) {
    console.error('rag-retrieve 异常:', err);
    return { results: [] };
  }
};

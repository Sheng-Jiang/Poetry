/**
 * battle-retrieve — RAG retrieval relay cloud function.
 *
 * Calls the existing CloudBase knowledge base search API via HTTP POST,
 * parses chunks back into PoemReference[], and filters by author if requested.
 */

const KB_HEADING_RE = /^##\s*(.+?)\s*·\s*(.+?)(?:（|\()(.+?)(?:）|\))/;

/**
 * 把知识库返回的一个 document 解析成 PoemReference。
 * 标题行 `## 标题 · 作者（朝代）` 是与语料生成脚本 buildKbFiles.ts 之间的格式契约。
 * 抽成独立函数仅为可测：导出的 `_parseDoc` 供 scripts/testRagParse.js 断言，
 * 运行时行为与内联版本完全一致。
 */
function parseDoc(doc) {
  const chunkText = doc?.data?.text ?? '';
  const match = chunkText.match(KB_HEADING_RE);

  // Extract title, author, dynasty
  const title = match?.[1]?.trim() ?? '';
  const docAuthor = match?.[2]?.trim() ?? '';
  const dynasty = match?.[3]?.trim() ?? '';

  // Remove heading line from chunk text
  const cleanText = chunkText.replace(/^##\s*.+\n*/, '').trim();

  const score = Number(doc?.score);
  return {
    text: cleanText,
    title,
    author: docAuthor,
    dynasty,
    source: doc?.documentSet?.fileTitle ?? '',
    // 相似度→距离，与 Gemini 侧 COSINE 距离同向
    distance: Number.isFinite(score) ? 1 - score : undefined,
  };
}
exports._parseDoc = parseDoc;

exports.main = async (event) => {
  const { text, author } = event;
  if (!text || typeof text !== 'string') {
    return { results: [] };
  }
  const topKRaw = Number(event.topK);
  const topK = Number.isFinite(topKRaw) ? Math.min(Math.max(1, topKRaw), 10) : 5;

  // SCF 运行时并不注入 TCB_ENV，真正可用的是 SCF_NAMESPACE（值即 env id）——
  // 此前误用不存在的 CBR_ENV_ID，导致 envId 恒为
  // undefined，函数每次都从下面的配置检查处静默返空，小程序端 RAG 从未生效。
  const envId = process.env.TCB_ENV || process.env.SCF_NAMESPACE;
  const apiKey = process.env.KB_API_KEY;
  const kbName = process.env.KB_NAME;

  if (!apiKey || !kbName || !envId) {
    console.error('RAG Retrieval Configuration missing:', { hasApiKey: !!apiKey, hasKbName: !!kbName, envId });
    return { results: [] };
  }

  try {
    const res = await fetch(
      `https://${envId}.api.tcloudbasegateway.com/v1/knowledge/search`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          collectionView: kbName,
          search: {
            content: text.slice(0, 500),
            // 知识库检索 API 不支持按元数据过滤（作者只存在于 chunk 正文的 ## 标题里），
            // 无法像 web 端 /api/retrieve 那样先按作者过滤再做向量检索，只能全局召回后再过滤。
            // 因此指定作者时必须放大召回量：语料约 600 篇、上百位作者，实测 limit=30 时
            // 苏轼/李清照/白居易的召回全部为空——某位作者的作品几乎不可能落进全局 top-30。
            // 100 是接口硬上限（超出会返回 HTTP 200 + code=FAILED_OPERATION，
            // "limit value must between 1 and 100"），不能再大。
            limit: author ? 100 : topK * 3,
          },
        }),
        signal: AbortSignal.timeout(10000),
      }
    );

    const body = await res.json();
    // 网关可能 HTTP 200 + code 字段报错，两者都要判
    if (!res.ok || body.code) {
      console.error(`Knowledge Base search failed: HTTP ${res.status} - ${JSON.stringify(body).slice(0, 500)}`);
      return { results: [] };
    }

    const docs = body?.data?.documents ?? [];

    let results = docs.map(parseDoc).filter((r) => r.text && r.title);

    // Filter by author if author filter is provided
    if (author && typeof author === 'string') {
      const targetAuthor = author.trim();
      results = results.filter((r) => r.author === targetAuthor);
    }

    return { results: results.slice(0, topK) };
  } catch (err) {
    console.error('RAG Retrieval failed:', err);
    return { results: [] };
  }
};

/**
 * HTTP 触发：POST /api/retrieve
 * RAG 检索：Azure AI Search 向量搜索。
 *
 * 支持两种过滤模式（Demo 4 核心内容）：
 * - filterMode=pre （默认）：AI Search filter 预过滤，永远返回该作者的最近邻
 * - filterMode=post：全局向量搜索 + 应用层后置过滤（复现 CloudBase 的行为）
 *
 * 请求体：{ text: string, author?: string, topK?: number, filterMode?: 'pre' | 'post' }
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { embed } from '../lib/azure-openai.js';
import { searchWithPreFilter, searchWithPostFilter } from '../lib/ai-search.js';

app.http('retrieve', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/retrieve',
  handler: async (req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> => {
    const body = (await req.json()) as {
      text?: string;
      author?: string;
      topK?: number;
      filterMode?: 'pre' | 'post';
    };

    const text = body?.text;
    if (typeof text !== 'string' || !text.trim()) {
      return { status: 400, jsonBody: { error: '缺少 text' } };
    }

    const author = typeof body.author === 'string' ? body.author.trim() : undefined;
    const topKRaw = Number(body.topK);
    const topK = Number.isFinite(topKRaw) ? Math.min(Math.max(1, topKRaw), 10) : 5;
    const filterMode = body.filterMode === 'post' ? 'post' : 'pre';

    try {
      // 用 text-embedding-3-small 生成查询向量（1536 维）
      const queryVector = await embed(text.slice(0, 2000));

      const results = filterMode === 'post'
        ? await searchWithPostFilter(queryVector, topK, author)
        : await searchWithPreFilter(queryVector, topK, author);

      return {
        jsonBody: {
          results: results.map((r) => ({
            text: r.text,
            title: r.title,
            author: r.author,
            dynasty: r.dynasty,
            source: r.source,
            distance: r.score,
          })),
          filterMode,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '检索失败';
      return { status: 502, jsonBody: { error: message } };
    }
  },
});

/**
 * HTTP 触发：POST /api/log
 * HITL 日志写入。Best-effort，不抛异常。
 *
 * 目前写入 Azure Table Storage / Cosmos DB。
 * 如果后续接 Application Insights，可以改为 custom event。
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

// 临时实现：日志写入 console（Application Insights 会自动收集）。
// 正式版接 Cosmos DB 或 Table Storage 后替换此处。

app.http('log', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/log',
  handler: async (req: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const body = await req.json() as Record<string, unknown>;
      const clientId = req.headers.get('x-client-id') || 'anon';

      // 结构化日志 → Application Insights customEvents
      context.log('HITL_LOG', {
        clientId,
        provider: body.provider ?? 'azure',
        model: body.model ?? '',
        inputText: typeof body.inputText === 'string' ? body.inputText.slice(0, 500) : '',
        form: body.form ?? '',
        finalPoem: typeof body.finalPoem === 'string' ? body.finalPoem.slice(0, 500) : '',
        totalRounds: body.totalRounds ?? 0,
        isFullyValid: body.isFullyValid === true,
        poet: body.poet ?? '',
        timestamp: new Date().toISOString(),
      });

      return { jsonBody: { ok: true } };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'log failed';
      return { status: 500, jsonBody: { error: message } };
    }
  },
});

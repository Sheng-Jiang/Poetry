/**
 * HTTP 触发：POST /api/log
 * HITL 日志写入。Best-effort，不抛异常。
 *
 * 采用云原生可观测性架构：
 * 结构化输出至 InvocationContext 日志流，由 Azure Application Insights 自动
 * 采集为 traces 与 customEvents（Demo 6 步骤 4 使用 KQL 统一查询分析）。
 * 这种方式避免了无持久化数据库或网络断连时的请求阻塞，具备最佳的无服务器解耦特性。
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';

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

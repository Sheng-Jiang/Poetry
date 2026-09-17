/**
 * HTTP 触发：POST /api/generate
 * SSE 流式中继 → Azure OpenAI。形状对标 code/web-api/src/index.ts 的 handleGenerate。
 *
 * 中继就是中继——提示词在客户端 prompts.ts 拼装，这里只转发。
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { stream as aoaiStream, streamWithDeployment, resolveDeployment } from '../lib/azure-openai.js';

app.http('generate', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/generate',
  handler: async (req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> => {
    const body = (await req.json()) as { prompt?: unknown; deployment?: unknown };
    const prompt = body?.prompt;
    if (typeof prompt !== 'string' || !prompt.trim()) {
      return { status: 400, jsonBody: { error: '缺少 prompt' } };
    }

    // 支持客户端指定部署名（四诗人路由），校验白名单并解析别名
    const rawDeployment = body?.deployment;
    const resolvedDeployment = resolveDeployment(rawDeployment);
    if (rawDeployment !== undefined && rawDeployment !== null && !resolvedDeployment) {
      return { status: 400, jsonBody: { error: '不支持的模型部署' } };
    }

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          const gen = rawDeployment !== undefined && rawDeployment !== null
            ? streamWithDeployment(prompt, resolvedDeployment!)
            : aoaiStream(prompt);

          for await (const text of gen) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ text })}\n\n`)
            );
          }
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        } catch (err) {
          const message = err instanceof Error ? err.message : '生成失败';
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ error: message })}\n\n`)
          );
        } finally {
          controller.close();
        }
      },
    });

    return {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
      body: readable,
    };
  },
});

/**
 * HTTP 触发：POST /api/complete 和 POST /api/mood
 * 单次完成中继（修正轮 + 意境识别）。形状对标 web-api 的 handleComplete。
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { complete as aoaiComplete, completeWithDeployment } from '../lib/azure-openai.js';

async function handleComplete(req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> {
  const body = (await req.json()) as { prompt?: string; deployment?: string };
  const prompt = body?.prompt;
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return { status: 400, jsonBody: { error: '缺少 prompt' } };
  }

  const deployment = body?.deployment;

  try {
    const text = deployment
      ? await completeWithDeployment(prompt, deployment)
      : await aoaiComplete(prompt);
    return { jsonBody: { text } };
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成失败';
    return { status: 502, jsonBody: { error: message } };
  }
}

app.http('complete', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/complete',
  handler: handleComplete,
});

app.http('mood', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/mood',
  handler: handleComplete,
});

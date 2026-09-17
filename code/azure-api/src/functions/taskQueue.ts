/**
 * HTTP 触发：
 * 1. POST /api/task-submit —— 异步提交作诗任务至 Service Bus，返回 202 Accepted
 * 2. GET  /api/task-status  —— 查询任务处理状态与格律结果
 *
 * 对应课堂 Demo 3 步骤 4–5：异步事件驱动架构
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { enqueueTask } from '../lib/serviceBus.js';
import { getTask, listRecentTasks } from '../lib/taskStore.js';
import { resolveDeployment } from '../lib/azure-openai.js';

app.http('task-submit', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/task-submit',
  handler: async (req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const body = (await req.json()) as {
        prompt?: unknown;
        poet?: unknown;
        deployment?: unknown;
        form?: unknown;
      };

      const prompt = body?.prompt;
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return { status: 400, jsonBody: { error: '缺少 prompt 字段' } };
      }

      const rawDeployment = body?.deployment;
      const resolvedDeployment = resolveDeployment(rawDeployment);
      if (rawDeployment !== undefined && rawDeployment !== null && !resolvedDeployment) {
        return { status: 400, jsonBody: { error: '不支持的模型部署' } };
      }

      const { taskId, mode } = await enqueueTask({
        prompt,
        poet: typeof body.poet === 'string' ? body.poet : undefined,
        deployment: resolvedDeployment ?? undefined,
        form: typeof body.form === 'string' ? body.form : undefined,
      });

      // 遵循 REST 规范返回 202 Accepted，并给出查询 status 的 URL
      return {
        status: 202,
        headers: {
          'Content-Type': 'application/json',
          'Location': `/api/task-status?id=${taskId}`,
        },
        jsonBody: {
          taskId,
          status: 'queued',
          mode,
          message: '任务已成功推入队列，正在异步调度处理中',
          statusUrl: `/api/task-status?id=${taskId}`,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '提交异步任务失败';
      return { status: 500, jsonBody: { error: message } };
    }
  },
});

app.http('task-status', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'api/task-status',
  handler: async (req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> => {
    const taskId = req.query.get('id');

    // 若未传 id，返回最近的任务列表（便于监控面板展示）
    if (!taskId) {
      const recent = listRecentTasks(10);
      return {
        status: 200,
        jsonBody: {
          total: recent.length,
          tasks: recent,
        },
      };
    }

    const task = getTask(taskId);
    if (!task) {
      return { status: 404, jsonBody: { error: `未找到任务 ${taskId}` } };
    }

    return {
      status: 200,
      jsonBody: task,
    };
  },
});

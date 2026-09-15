/**
 * Azure Functions Service Bus 队列触发器：task-worker
 *
 * 监听 `ai-tasks` 队列，从队列消费异步作诗任务，
 * 驱动 Azure OpenAI 模型生成、调用 @poetry/core 跑格律校验，
 * 出律则进行 Agentic Loop 重试自愈。
 *
 * 对应课堂 Demo 3 步骤 4：创建第二个 Function：Service Bus 触发器
 */

import { app, type InvocationContext } from '@azure/functions';
import { processPoemTask } from '../lib/serviceBus.js';
import type { AsyncTaskRecord } from '../lib/taskStore.js';

const QUEUE_NAME = process.env.AZURE_SERVICE_BUS_QUEUE_NAME || 'ai-tasks';

// 仅当定义了 Service Bus 连接配置时注册队列监听 Function
if (process.env.AZURE_SERVICE_BUS_CONNECTION_STRING) {
  app.serviceBusQueue('task-worker', {
    connection: 'AZURE_SERVICE_BUS_CONNECTION_STRING',
    queueName: QUEUE_NAME,
    handler: async (message: unknown, context: InvocationContext): Promise<void> => {
      context.log(`[ServiceBusWorker] 收到新队列消息:`, message);
      const task = message as AsyncTaskRecord;
      if (task && task.taskId) {
        await processPoemTask(task);
        context.log(`[ServiceBusWorker] 任务 ${task.taskId} 消费完成`);
      }
    },
  });
}

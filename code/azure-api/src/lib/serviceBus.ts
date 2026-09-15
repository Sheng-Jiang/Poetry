/**
 * Azure Service Bus 客户端与消息队列封装。
 *
 * 用于 Demo 3 步骤 4–5：事件驱动异步工作流。
 * - 支持 Service Bus 队列 `ai-tasks` 发送与接收
 * - 认证支持 Connection String 与 DefaultAzureCredential (托管标识)
 * - 当未配置 Service Bus 时，自动回退到本地异步队列，确保课堂在任何网络环境下均可顺畅演示
 */

import { ServiceBusClient, type ServiceBusSender, type ServiceBusReceivedMessage } from '@azure/service-bus';
import { DefaultAzureCredential } from '@azure/identity';
import { saveTask, updateTask, type AsyncTaskRecord } from './taskStore.js';
import { completeWithDeployment } from './azure-openai.js';
import { checkPoem } from './core-bridge.js';

const QUEUE_NAME = process.env.AZURE_SERVICE_BUS_QUEUE_NAME || 'ai-tasks';

let sbClient: ServiceBusClient | null = null;
let senderInstance: ServiceBusSender | null = null;

function getServiceBusClient(): ServiceBusClient | null {
  if (sbClient) return sbClient;

  const connStr = process.env.AZURE_SERVICE_BUS_CONNECTION_STRING;
  const namespace = process.env.AZURE_SERVICE_BUS_FULLY_QUALIFIED_NAMESPACE;

  if (connStr) {
    sbClient = new ServiceBusClient(connStr);
    return sbClient;
  }

  if (namespace) {
    sbClient = new ServiceBusClient(namespace, new DefaultAzureCredential());
    return sbClient;
  }

  return null;
}

function getSender(): ServiceBusSender | null {
  if (senderInstance) return senderInstance;
  const client = getServiceBusClient();
  if (!client) return null;
  senderInstance = client.createSender(QUEUE_NAME);
  return senderInstance;
}

/**
 * 将任务推入 Service Bus 队列 `ai-tasks`。
 * 若 Service Bus 未配置，则记录任务并在后台启动本地 Worker 执行（保证演示不卡壳）。
 */
export async function enqueueTask(payload: {
  prompt: string;
  poet?: string;
  deployment?: string;
  form?: string;
}): Promise<{ taskId: string; mode: 'service-bus' | 'local-worker' }> {
  const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const record: AsyncTaskRecord = {
    taskId,
    status: 'queued',
    prompt: payload.prompt,
    poet: payload.poet,
    deployment: payload.deployment,
    form: payload.form,
    createdAt: new Date().toISOString(),
  };

  saveTask(record);

  const sender = getSender();
  if (sender) {
    await sender.sendMessages({
      body: record,
      messageId: taskId,
      contentType: 'application/json',
      applicationProperties: {
        poet: payload.poet ?? '',
        deployment: payload.deployment ?? '',
      },
    });
    return { taskId, mode: 'service-bus' };
  }

  // 本地异步 Worker 兜底（在进程内微任务中异步消费）
  setTimeout(() => {
    void processPoemTask(record);
  }, 100);

  return { taskId, mode: 'local-worker' };
}

/**
 * 核心工作流处理函数：
 * 消费一条任务 -> 调模型 -> 跑 checkPoem() 校验 -> 若不合格则至多 3 轮 Agentic 修正 -> 保存结果
 */
export async function processPoemTask(task: AsyncTaskRecord): Promise<void> {
  const taskId = task.taskId;
  updateTask(taskId, {
    status: 'running',
    startedAt: new Date().toISOString(),
  });

  const deployment = task.deployment || process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
  let currentPrompt = task.prompt;
  let totalRounds = 0;
  const maxRounds = 3;
  let finalPoem = '';
  let isFullyValid = false;
  let lastChecks: Record<string, unknown> = {};

  try {
    while (totalRounds < maxRounds) {
      totalRounds++;
      // 注意：重试必须每次新建 AbortSignal.timeout()，不可复用
      const _signal = AbortSignal.timeout(120_000);

      // 调用模型
      const generated = await completeWithDeployment(currentPrompt, deployment);
      finalPoem = generated.trim();

      // 确定性格律校验引擎校验
      const checkRes = checkPoem(finalPoem);
      isFullyValid = checkRes.isValid;
      lastChecks = {
        isValid: checkRes.isValid,
        form: checkRes.detectedPattern?.name ?? '未知体裁',
        rhymeCategory: checkRes.detectedPattern?.rhymeCategory ?? '',
        violations: checkRes.violations ?? [],
      };

      if (isFullyValid) {
        break;
      }

      // 如果格律不合格且还有轮次，拼接修正反馈提示词
      const feedback = checkRes.violations?.length
        ? checkRes.violations.map((v) => `第${v.lineIndex + 1}句：${v.char}字（${v.reason}）`).join('；')
        : '平仄或押韵未完全合格';

      currentPrompt = `${task.prompt}\n\n【格律修正提示（第${totalRounds}轮反馈）】：\n你上一轮生成的诗句为：\n${finalPoem}\n\n经引擎严格检测，存在以下格律问题：\n${feedback}\n请吸取上述反馈，重新创作一首完全符合格律规范的诗作，直接输出诗句。`;
    }

    updateTask(taskId, {
      status: 'completed',
      completedAt: new Date().toISOString(),
      poem: finalPoem,
      rounds: totalRounds,
      isFullyValid,
      checks: lastChecks,
    });
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    updateTask(taskId, {
      status: 'failed',
      completedAt: new Date().toISOString(),
      error: errorMsg,
      rounds: totalRounds,
      poem: finalPoem || undefined,
    });
  }
}

/**
 * 启动 Service Bus 接收监听器（长驻 Worker）。
 */
export function startServiceBusReceiver(): void {
  const client = getServiceBusClient();
  if (!client) return;

  const receiver = client.createReceiver(QUEUE_NAME);
  receiver.subscribe({
    processMessage: async (message: ServiceBusReceivedMessage) => {
      const task = message.body as AsyncTaskRecord;
      if (task && task.taskId) {
        await processPoemTask(task);
      }
    },
    processError: async (args) => {
      console.error('[ServiceBusReceiver Error]', args.error);
    },
  });
}

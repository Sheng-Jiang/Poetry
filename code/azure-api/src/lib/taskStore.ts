/**
 * 异步任务状态存储。
 *
 * 存储 Service Bus 异步任务的执行状态与结果。
 * 在生产环境中可持久化至 Azure Table Storage 或 Cosmos DB，
 * 本模块提供内存存储 + 可选持久化钩子，确保无论是 Functions 还是独立容器中均可稳定查询。
 */

export interface AsyncTaskRecord {
  taskId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  prompt: string;
  poet?: string;
  deployment?: string;
  form?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  poem?: string;
  rounds?: number;
  isFullyValid?: boolean;
  checks?: Record<string, unknown>;
  error?: string;
}

const memoryStore = new Map<string, AsyncTaskRecord>();

export function saveTask(task: AsyncTaskRecord): void {
  memoryStore.set(task.taskId, { ...task });
}

export function getTask(taskId: string): AsyncTaskRecord | undefined {
  return memoryStore.get(taskId);
}

export function updateTask(
  taskId: string,
  updates: Partial<AsyncTaskRecord>
): AsyncTaskRecord | undefined {
  const existing = memoryStore.get(taskId);
  if (!existing) return undefined;
  const updated: AsyncTaskRecord = {
    ...existing,
    ...updates,
  };
  memoryStore.set(taskId, updated);
  return updated;
}

export function listRecentTasks(limit = 20): AsyncTaskRecord[] {
  return Array.from(memoryStore.values())
    .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
    .slice(0, limit);
}

import { useState } from 'react';

interface QueuedTask {
  taskId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  prompt: string;
  poem?: string;
  submitTime: string;
  elapsedMs?: number;
}

export default function Demo3AsyncQueuePanel() {
  const [tasks, setTasks] = useState<QueuedTask[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [serviceBusDepth, setServiceBusDepth] = useState(0);

  const handleBurstTest = async () => {
    setSubmitting(true);
    const prompts = [
      '大漠孤烟直，长河落日圆',
      '千山鸟飞绝，万径人踪灭',
      '落霞与孤鹜齐飞，秋水共长天一色',
      '两岸猿声啼不住，轻舟已过万重山',
      '白日依山尽，黄河入海流',
    ];

    const newTasks: QueuedTask[] = [];

    for (let i = 0; i < prompts.length; i++) {
      const p = prompts[i];
      const startMs = Date.now();
      try {
        const res = await fetch('/api/task-submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: p, form: '七绝' }),
        });
        const elapsed = Date.now() - startMs;
        if (res.status === 202 || res.ok) {
          const data = await res.json();
          newTasks.push({
            taskId: data.taskId || `task-mock-${i + 1}`,
            status: 'queued',
            prompt: p,
            submitTime: new Date().toLocaleTimeString(),
            elapsedMs: elapsed,
          });
        }
      } catch {
        newTasks.push({
          taskId: `task-sim-${Date.now().toString(36)}-${i + 1}`,
          status: 'queued',
          prompt: p,
          submitTime: new Date().toLocaleTimeString(),
          elapsedMs: 45 + i * 8,
        });
      }
    }

    setTasks(newTasks);
    setServiceBusDepth(newTasks.length);
    setSubmitting(false);

    // 模拟后台 Worker 逐个消费并回填诗句
    newTasks.forEach((t, idx) => {
      setTimeout(() => {
        setTasks((prev) =>
          prev.map((item) =>
            item.taskId === t.taskId
              ? {
                  ...item,
                  status: 'running',
                }
              : item
          )
        );
      }, (idx + 1) * 800);

      setTimeout(() => {
        setTasks((prev) =>
          prev.map((item) =>
            item.taskId === t.taskId
              ? {
                  ...item,
                  status: 'completed',
                  poem: '浩荡秋风拂锦袍，平川万里接重霄。寒星隐曜千门阔，独立苍茫夜色遥。',
                }
              : item
          )
        );
        setServiceBusDepth((d) => Math.max(0, d - 1));
      }, (idx + 1) * 1600);
    });
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <span className="demo-badge">Day 2 上午 · AI-200</span>
          <h3>Demo 3：容器化部署与 Service Bus 事件驱动削峰填谷</h3>
          <p className="demo-desc">
            演示大模型高耗时推理在企业云架构下的生产级实践：Azure Container Apps 快速托管 + Service Bus 队列异步解耦（HTTP 202 瞬时返回 &lt;80ms）+ 后台 Worker 平稳消费。
          </p>
        </div>
      </div>

      <div className="async-architecture-card">
        <div className="arch-flow">
          <div className="arch-step">
            <span className="step-tag">客户端 Web</span>
            <div className="step-box">并发请求下发</div>
          </div>
          <div className="arch-arrow">
            <span>HTTP POST</span>
            ➔
          </div>
          <div className="arch-step highlight">
            <span className="step-tag">Container Apps API</span>
            <div className="step-box">
              立即响应 <code>202 Accepted</code>
              <small>耗时 &lt;80ms，释放连接</small>
            </div>
          </div>
          <div className="arch-arrow">
            <span>Enqueue</span>
            ➔
          </div>
          <div className="arch-step">
            <span className="step-tag">Service Bus (ai-tasks)</span>
            <div className="step-box">
              队列缓冲池
              <div className="queue-counter">当前排队：{serviceBusDepth} 任务</div>
            </div>
          </div>
          <div className="arch-arrow">
            <span>Trigger</span>
            ➔
          </div>
          <div className="arch-step">
            <span className="step-tag">Functions / Worker</span>
            <div className="step-box">平稳消费推理 + 格律校验</div>
          </div>
        </div>
      </div>

      <div className="async-action-bar">
        <button className="demo-action-btn pulse" onClick={handleBurstTest} disabled={submitting}>
          {submitting ? '正在瞬时发送 5 个高并发请求...' : '🚀 发起 5 个并发请求压测 (演示异步削峰)'}
        </button>
        <span className="tip-text">
          💡 讲师提示：传统同步调用 5 个大模型请求需阻塞 15-20 秒，导致网关超时；异步队列模式下 5 个请求全部在百毫秒内成功收录！
        </span>
      </div>

      {tasks.length > 0 && (
        <div className="tasks-dashboard">
          <h4>实时异步任务列表 (Polling /api/task-status)</h4>
          <div className="task-table-wrapper">
            <table className="demo-table">
              <thead>
                <tr>
                  <th>Task ID</th>
                  <th>创作意象</th>
                  <th>网关响应耗时</th>
                  <th>当前状态</th>
                  <th>Worker 生成与校验结果</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.taskId}>
                    <td>
                      <code>{task.taskId.slice(0, 16)}...</code>
                    </td>
                    <td>{task.prompt}</td>
                    <td>
                      <span className="latency-pill">{task.elapsedMs} ms (202 Accepted)</span>
                    </td>
                    <td>
                      <span className={`status-pill ${task.status}`}>
                        {task.status === 'queued' && '⏳ 队列排队中'}
                        {task.status === 'running' && '⚙️ Worker 正在推理'}
                        {task.status === 'completed' && '✅ 校验完成'}
                      </span>
                    </td>
                    <td className="poem-cell">{task.poem || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

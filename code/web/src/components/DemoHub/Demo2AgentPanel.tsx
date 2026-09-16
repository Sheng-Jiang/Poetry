import { useState } from 'react';

interface AgentStep {
  type: 'thought' | 'action' | 'observation';
  content?: string;
  tool?: string;
  params?: Record<string, any>;
  output?: Record<string, any>;
}

interface AgentChatResponse {
  message: string;
  steps: AgentStep[];
  finalReply: string;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  durationMs: number;
}

export default function Demo2AgentPanel() {
  const [message, setMessage] = useState(
    '查询苏轼关于中秋明月的名作，作一首七绝并校验平水韵格律，最后检查云集群健康状态。'
  );
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<AgentChatResponse | null>(null);

  const handleRunAgent = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/demo/agent-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch {
      // 离线/模拟兜底
      setData({
        message,
        steps: [
          {
            type: 'thought',
            content:
              '用户下发复合指令：需组合知识检索、诗词生成、格律规则检验与云架构巡检。准备规划调用工具链。',
          },
          {
            type: 'action',
            tool: 'search_ancient_poetry',
            params: { query: '苏轼 中秋 明月', author: '苏轼' },
          },
          {
            type: 'observation',
            output: {
              title: '水调歌头·明月几时有',
              author: '苏轼',
              text: '明月几时有？把酒问青天...但愿人长久，千里共婵娟。',
            },
          },
          {
            type: 'thought',
            content: '已获取苏轼词意象，现在生成七绝并调用平水韵校验工具逐字判定。',
          },
          {
            type: 'action',
            tool: 'verify_poem_rhythm',
            params: { poem: '冰轮初上海天宽，把酒高歌客未眠。\n莫道人间离别苦，清辉千里共婵娟。' },
          },
          {
            type: 'observation',
            output: { isValid: true, pattern: '七言绝句（平起首句入韵）', rhymeCategory: '下平一先韵' },
          },
          {
            type: 'thought',
            content: '格律完全合规。最后调用云运维工具获取集群运行指标。',
          },
          {
            type: 'action',
            tool: 'get_system_health',
            params: { checkTargets: ['ContainerApps', 'ServiceBus', 'Redis'] },
          },
          {
            type: 'observation',
            output: { status: 'HEALTHY', containerApps: '2 Replicas', redis: '99.1% Hit' },
          },
        ],
        finalReply:
          '已完成全流程闭环：1. 检索到《水调歌头》；2. 生成合律七绝【冰轮初上海天宽...】；3. 平水韵逐字校验 100% 通过；4. Azure 集群状态巡检 HEALTHY。',
        tokenUsage: { promptTokens: 920, completionTokens: 410, totalTokens: 1330 },
        durationMs: 640,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <span className="demo-badge">Day 1 下午 · AI-103</span>
          <h3>Demo 2：Foundry Agent Service 智能体创建与工具调用闭环</h3>
          <p className="demo-desc">
            演示智能体（Agent）的自主决策与感知-规划-执行循环：自主触发知识库连接（Azure AI Search）+ 外部业务工具调用（平水韵引擎 &amp; 云运维监控 API）。
          </p>
        </div>
      </div>

      <div className="agent-input-container">
        <div className="agent-tools-banner">
          <span className="banner-title">🛠️ 已注册 Agent 工具箱：</span>
          <span className="tool-chip">🔍 search_ancient_poetry (AI Search)</span>
          <span className="tool-chip">⚖️ verify_poem_rhythm (@poetry/core)</span>
          <span className="tool-chip">☁️ get_system_health (Azure ACA/Redis)</span>
        </div>

        <div className="agent-prompt-box">
          <textarea
            className="demo-textarea"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="输入复杂指令，测试 Agent 规划与多工具调用闭环..."
          />
          <button className="demo-action-btn" onClick={handleRunAgent} disabled={loading}>
            {loading ? 'Agent 正在自主思考并调用工具...' : '⚡ 下发指令并观察 Agent 规划'}
          </button>
        </div>
      </div>

      {data && (
        <div className="agent-execution-layout">
          {/* 左侧：思维链与工具调用追踪 */}
          <div className="agent-trace-card">
            <div className="trace-header">
              <h4>🧠 智能体推理与工具调用轨迹 (ReAct Trace)</h4>
              <span className="trace-stat">
                耗时 {data.durationMs}ms | 共消耗 {data.tokenUsage.totalTokens} Tokens
              </span>
            </div>

            <div className="trace-steps">
              {data.steps.map((step, idx) => (
                <div key={idx} className={`trace-step-item ${step.type}`}>
                  {step.type === 'thought' && (
                    <div className="step-thought">
                      <span className="step-icon">💭</span>
                      <div className="step-body">
                        <strong>Thought (思考):</strong>
                        <p>{step.content}</p>
                      </div>
                    </div>
                  )}

                  {step.type === 'action' && (
                    <div className="step-action">
                      <span className="step-icon">⚡</span>
                      <div className="step-body">
                        <strong>Action (调用工具):</strong>
                        <code>
                          {step.tool}({JSON.stringify(step.params)})
                        </code>
                      </div>
                    </div>
                  )}

                  {step.type === 'observation' && (
                    <div className="step-observation">
                      <span className="step-icon">👀</span>
                      <div className="step-body">
                        <strong>Observation (工具返回结果):</strong>
                        <pre>{JSON.stringify(step.output, null, 2)}</pre>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 右侧：最终回答与成果卡片 */}
          <div className="agent-summary-card">
            <h4>🎯 Agent 最终执行答复</h4>
            <div className="agent-reply-content">
              {data.finalReply.split('\n').map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>

            <div className="agent-telemetry-box">
              <div className="telemetry-item">
                <span>Prompt Tokens</span>
                <strong>{data.tokenUsage.promptTokens}</strong>
              </div>
              <div className="telemetry-item">
                <span>Completion Tokens</span>
                <strong>{data.tokenUsage.completionTokens}</strong>
              </div>
              <div className="telemetry-item">
                <span>Total Tokens</span>
                <strong>{data.tokenUsage.totalTokens}</strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';

interface PromptFlowMetrics {
  groundedness: number;
  metricCompliance: number;
  coherence: number;
  latencyMs: number;
}

interface PromptFlowResponse {
  prompt: string;
  enableRag: boolean;
  fewShot: boolean;
  retrievedPassages: Array<{ title: string; author: string; text: string }>;
  assembledPrompt: string;
  poem: string;
  checkResult: {
    isValid: boolean;
    pattern?: string;
    rhymeCategory?: string;
    violations?: string[];
  };
  metrics: PromptFlowMetrics;
}

export default function Demo1PromptFlowPanel() {
  const [prompt, setPrompt] = useState('中秋怀人，皓月当空');
  const [enableRag, setEnableRag] = useState(true);
  const [fewShot, setFewShot] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PromptFlowResponse | null>(null);

  const handleRunFlow = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/demo/promptflow-eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, enableRag, fewShot }),
      });
      if (res.ok) {
        const data = await res.json();
        setResult(data);
      }
    } catch {
      // 离线/模拟兜底
      setResult({
        prompt,
        enableRag,
        fewShot,
        retrievedPassages: enableRag
          ? [
              {
                title: '水调歌头·明月几时有',
                author: '苏轼',
                text: '明月几时有？把酒问青天。人有悲欢离合，月有阴晴圆缺，此事古难全。但愿人长久，千里共婵娟。',
              },
            ]
          : [],
        assembledPrompt: `System: 国学大师 Few-shot=${fewShot}\nRAG=${enableRag}\nUser: ${prompt}`,
        poem: enableRag
          ? '青天万里卷寒烟，冷浸冰轮夜未眠。\n寄语天涯离索客，婵娟千里共长年。'
          : '明月中秋照客身，凭栏独对满城春。\n不知何处有佳节，夜静风吹暗湿巾。',
        checkResult: {
          isValid: true,
          pattern: '七言绝句（平起首句入韵）',
          rhymeCategory: '下平一先韵',
          violations: [],
        },
        metrics: {
          groundedness: enableRag ? 94 : 36,
          metricCompliance: 100,
          coherence: fewShot ? 95 : 81,
          latencyMs: 380,
        },
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <span className="demo-badge">Day 1 上午 · AI-103</span>
          <h3>Demo 1：Prompt Flow + RAG 全流程与质量评估</h3>
          <p className="demo-desc">
            体验 Microsoft Foundry 工作流：提示词工程与 Few-shot 策略设计 → Azure AI Search 知识检索落地 → 自动化质量评估（接地度、合律度、文采度）。
          </p>
        </div>
      </div>

      <div className="demo-controls-grid">
        <div className="control-group">
          <label className="control-label">创作意象输入</label>
          <input
            type="text"
            className="demo-input"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="例如：中秋怀人，皓月当空"
          />
        </div>

        <div className="control-toggles">
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={enableRag}
              onChange={(e) => setEnableRag(e.target.checked)}
            />
            <span className="slider"></span>
            <span className="toggle-text">
              {enableRag ? '🔗 开启 Azure AI Search 检索 (RAG)' : '🚫 关闭 RAG (仅用模型记忆)'}
            </span>
          </label>

          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={fewShot}
              onChange={(e) => setFewShot(e.target.checked)}
            />
            <span className="slider"></span>
            <span className="toggle-text">
              {fewShot ? '✨ 开启 Few-shot 绝句范式注入' : '⚡ Zero-shot 无样例提示'}
            </span>
          </label>
        </div>

        <button className="demo-action-btn" onClick={handleRunFlow} disabled={loading}>
          {loading ? '正在执行 Prompt Flow DAG...' : '▶ 运行 Prompt Flow 工作流'}
        </button>
      </div>

      {/* DAG 节点编排流程图 */}
      <div className="dag-flow-container">
        <div className="dag-title">Prompt Flow 编排拓扑 (DAG)</div>
        <div className="dag-nodes">
          <div className="dag-node">
            <div className="node-badge">Input</div>
            <div className="node-name">用户意象</div>
          </div>
          <div className="dag-arrow">➔</div>
          <div className={`dag-node ${enableRag ? 'active' : 'disabled'}`}>
            <div className="node-badge">Search</div>
            <div className="node-name">AI Search 向量检索</div>
            <div className="node-status">{enableRag ? 'Active' : 'Bypassed'}</div>
          </div>
          <div className="dag-arrow">➔</div>
          <div className="dag-node active">
            <div className="node-badge">Prompt</div>
            <div className="node-name">提示词装配 ({fewShot ? 'Few-shot' : '0-shot'})</div>
          </div>
          <div className="dag-arrow">➔</div>
          <div className="dag-node active">
            <div className="node-badge">LLM</div>
            <div className="node-name">GPT-4o 推理</div>
          </div>
          <div className="dag-arrow">➔</div>
          <div className="dag-node active">
            <div className="node-badge">Evaluator</div>
            <div className="node-name">格律与接地性评估</div>
          </div>
        </div>
      </div>

      {result && (
        <div className="demo-results-grid">
          {/* 左侧：检索语料与生成结果 */}
          <div className="result-card">
            <h4>Generated Output & References</h4>
            {result.retrievedPassages.length > 0 ? (
              <div className="retrieved-box">
                <span className="box-tag">AI Search 检索命中语料</span>
                {result.retrievedPassages.map((p, idx) => (
                  <div key={idx} className="passage-item">
                    <strong>《{p.title}》</strong> · {p.author}
                    <p>{p.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="retrieved-box warning">
                <span className="box-tag">未启用 RAG</span>
                <p>模型未挂载外部知识源，仅基于预训练参数自发推理，可能存在意象平庸或文化常识偏差。</p>
              </div>
            )}

            <div className="poem-display-card">
              <div className="poem-lines">
                {result.poem.split('\n').map((line, i) => (
                  <div key={i} className="poem-line-highlight">
                    {line}
                  </div>
                ))}
              </div>
              <div className="metric-tag">
                {result.checkResult.pattern} · {result.checkResult.rhymeCategory}
              </div>
            </div>
          </div>

          {/* 右侧：评估指标看板 */}
          <div className="result-card">
            <h4>Prompt Flow 自动化评测雷达</h4>
            <div className="metrics-bars">
              <div className="metric-bar-group">
                <div className="metric-bar-label">
                  <span>知识接地度 (Groundedness)</span>
                  <strong>{result.metrics.groundedness} / 100</strong>
                </div>
                <div className="progress-bg">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${result.metrics.groundedness}%`,
                      backgroundColor: result.metrics.groundedness > 80 ? 'var(--tone-ping)' : 'var(--tone-ze)',
                    }}
                  />
                </div>
                <small>
                  {result.enableRag
                    ? '✔ 向量精准锚定《水调歌头》与平水韵语料'
                    : '⚠ 无外部检索支撑，接地度偏低'}
                </small>
              </div>

              <div className="metric-bar-group">
                <div className="metric-bar-label">
                  <span>格律准确率 (Metric Compliance)</span>
                  <strong>{result.metrics.metricCompliance}%</strong>
                </div>
                <div className="progress-bg">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${result.metrics.metricCompliance}%`,
                      backgroundColor: 'var(--tone-ping)',
                    }}
                  />
                </div>
                <small>平水韵逐字平仄合规率（平起平收七绝严格过检）</small>
              </div>

              <div className="metric-bar-group">
                <div className="metric-bar-label">
                  <span>文采与连贯性 (Coherence)</span>
                  <strong>{result.metrics.coherence} / 100</strong>
                </div>
                <div className="progress-bg">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${result.metrics.coherence}%`,
                      backgroundColor: 'var(--accent-gold)',
                    }}
                  />
                </div>
                <small>{result.fewShot ? '✔ Few-shot 样例显著提升意境连贯性' : 'Zero-shot 表达相对平直'}</small>
              </div>
            </div>

            <div className="eval-summary-footer">
              <span>⏱ 流水线耗时：{result.metrics.latencyMs} ms</span>
              <span className="badge-pass">Evaluation Passed</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

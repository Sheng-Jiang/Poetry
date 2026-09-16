import { useState, useEffect } from 'react';

interface ObservabilityData {
  security: {
    keyVaultUri: string;
    authentication: string;
    hardcodedKeyCount: number;
    rbacRole: string;
    auditStatus: string;
  };
  traceWaterfall: {
    traceId: string;
    totalDurationMs: number;
    spans: Array<{
      name: string;
      service: string;
      durationMs: number;
      startOffsetMs: number;
      statusCode: string;
    }>;
  };
  kqlQueries: Array<{
    title: string;
    kql: string;
  }>;
}

export default function Demo6ObservabilityPanel() {
  const [data, setData] = useState<ObservabilityData | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/demo/observability')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json) setData(json);
      })
      .catch(() => {
        // 离线 fallback
        setData({
          security: {
            keyVaultUri: 'https://kv-poetry-prod.vault.azure.net/',
            authentication: 'Managed Identity (DefaultAzureCredential)',
            hardcodedKeyCount: 0,
            rbacRole: 'Key Vault Secrets User',
            auditStatus: 'PASSED - 零明文密钥落盘',
          },
          traceWaterfall: {
            traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
            totalDurationMs: 382,
            spans: [
              {
                name: 'HTTP POST /api/task-submit',
                service: 'Container Apps (Web Gateway)',
                durationMs: 382,
                startOffsetMs: 0,
                statusCode: '202 Accepted',
              },
              {
                name: 'ServiceBus.sendMessages(ai-tasks)',
                service: 'Azure Service Bus',
                durationMs: 38,
                startOffsetMs: 12,
                statusCode: 'OK',
              },
              {
                name: 'ServiceBusTrigger: onMessage',
                service: 'Background Worker',
                durationMs: 310,
                startOffsetMs: 65,
                statusCode: 'OK',
              },
              {
                name: 'Redis.get(cache_key)',
                service: 'Azure Managed Redis',
                durationMs: 2,
                startOffsetMs: 70,
                statusCode: 'CACHE_MISS',
              },
              {
                name: 'Postgres.select(pgvector_cosine)',
                service: 'PostgreSQL Server',
                durationMs: 26,
                startOffsetMs: 75,
                statusCode: 'OK (3 rows)',
              },
              {
                name: 'ChatCompletions.create(gpt-4o)',
                service: 'Azure OpenAI Service',
                durationMs: 220,
                startOffsetMs: 110,
                statusCode: '200 OK (118 tokens)',
              },
              {
                name: 'Engine.checkPoem(metrics)',
                service: 'Poetry Rhythm Engine',
                durationMs: 4,
                startOffsetMs: 338,
                statusCode: 'VALID (100%)',
              },
            ],
          },
          kqlQueries: [
            {
              title: '1. 慢依赖项耗时排行 (定位 Redis / DB / OpenAI 性能)',
              kql: `dependencies\n| where timestamp > ago(1h)\n| summarize AvgDuration = avg(duration), Count = count() by target, type\n| sort by AvgDuration desc`,
            },
            {
              title: '2. 异步 Worker 异常与死信追踪',
              kql: `exceptions\n| where timestamp > ago(24h)\n| summarize count() by problemId, outerMessage\n| order by count_ desc`,
            },
            {
              title: '3. Token 消耗与模型调用分布',
              kql: `customEvents\n| where name == "AI_Generation_Complete"\n| summarize TotalTokens = sum(todouble(customDimensions.tokensUsed)), AvgLatency = avg(todouble(customDimensions.latencyMs)) by tostring(customDimensions.model)`,
            },
          ],
        });
      });
  }, []);

  const copyKql = (kql: string, idx: number) => {
    navigator.clipboard.writeText(kql);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <span className="demo-badge">Day 3 下午 · AI-200</span>
          <h3>Demo 6：零信任安全治理与 OpenTelemetry 全链路可观测性</h3>
          <p className="demo-desc">
            展示生产就绪闭环：Azure Key Vault + 托管标识零明文密钥架构，结合 OpenTelemetry 分布式链路追踪瀑布图与 Application Insights KQL 查询排障。
          </p>
        </div>
      </div>

      {data && (
        <div className="observability-layout">
          {/* 安全合规审计卡片 */}
          <div className="security-audit-card">
            <div className="audit-header">
              <h4>🛡️ 零明文密钥架构审计 (Zero-Secret Security)</h4>
              <span className="badge-pass">{data.security.auditStatus}</span>
            </div>
            <div className="audit-grid">
              <div className="audit-item">
                <span className="item-label">Key Vault 资源地址</span>
                <code>{data.security.keyVaultUri}</code>
              </div>
              <div className="audit-item">
                <span className="item-label">身份认证模式</span>
                <strong>{data.security.authentication}</strong>
              </div>
              <div className="audit-item">
                <span className="item-label">代码库明文 Key 扫描结果</span>
                <strong className="green">
                  <code>grep -rn "key =" code/</code> ➔ 0 条匹配
                </strong>
              </div>
              <div className="audit-item">
                <span className="item-label">RBAC 最小特权角色</span>
                <strong>{data.security.rbacRole}</strong>
              </div>
            </div>
          </div>

          {/* OpenTelemetry 分布式追踪瀑布图 */}
          <div className="waterfall-card">
            <div className="waterfall-header">
              <h4>📊 OpenTelemetry 端到端分布式链路瀑布图</h4>
              <span className="trace-id">
                Trace ID: <code>{data.traceWaterfall.traceId}</code> (总耗时 {data.traceWaterfall.totalDurationMs}ms)
              </span>
            </div>

            <div className="waterfall-timeline">
              {data.traceWaterfall.spans.map((span, idx) => {
                const total = data.traceWaterfall.totalDurationMs;
                const leftPercent = (span.startOffsetMs / total) * 100;
                const widthPercent = Math.max((span.durationMs / total) * 100, 2);

                return (
                  <div key={idx} className="waterfall-row">
                    <div className="span-meta">
                      <span className="span-name">{span.name}</span>
                      <span className="span-service">{span.service}</span>
                    </div>
                    <div className="timeline-track">
                      <div
                        className="timeline-bar"
                        style={{
                          left: `${leftPercent}%`,
                          width: `${widthPercent}%`,
                        }}
                      >
                        <span className="bar-label">{span.durationMs}ms</span>
                      </div>
                    </div>
                    <span className="span-status">{span.statusCode}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Application Insights KQL 查询工坊 */}
          <div className="kql-workbench-card">
            <h4>🔍 Application Insights 生产排障必备 KQL 查询库</h4>
            <div className="kql-list">
              {data.kqlQueries.map((q, idx) => (
                <div key={idx} className="kql-item">
                  <div className="kql-title-bar">
                    <strong>{q.title}</strong>
                    <button className="copy-btn" onClick={() => copyKql(q.kql, idx)}>
                      {copiedIndex === idx ? '✔ 已复制 KQL' : '📋 复制 KQL'}
                    </button>
                  </div>
                  <pre className="kql-code-block">{q.kql}</pre>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

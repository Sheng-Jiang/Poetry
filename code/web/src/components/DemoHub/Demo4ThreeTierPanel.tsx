import { useState } from 'react';

interface TierData {
  name: string;
  role: string;
  status: string;
  latencyMs: number;
  speedupRatio: string;
  note: string;
}

interface FilterResult {
  name: string;
  recalledCount: number;
  results: Array<{ author: string; title: string; snippet: string; score: number }>;
  comment: string;
}

interface ThreeTierResponse {
  query: string;
  author: string;
  tiers: TierData[];
  filterComparison: {
    preFilter: FilterResult;
    postFilter: FilterResult;
  } | null;
}

export default function Demo4ThreeTierPanel() {
  const [query, setQuery] = useState('明月几时有');
  const [author, setAuthor] = useState('苏轼');
  const [compareFilter] = useState(true);
  const [forceHit, setForceHit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ThreeTierResponse | null>(null);

  const handleSearch = async (hitState = forceHit) => {
    setLoading(true);
    try {
      const res = await fetch('/api/demo/three-tier', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, author, compareFilter, forceHit: hitState }),
      });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch {
      // 离线 fallback
      setData({
        query,
        author,
        tiers: [
          {
            name: 'L1: Azure Managed Redis',
            role: '高速热点缓存',
            status: hitState ? 'HIT (缓存命中)' : 'MISS (首次查询未命中)',
            latencyMs: hitState ? 1.8 : 2.4,
            speedupRatio: hitState ? '76x 极速' : '-',
            note: '内存级响应，高频相同查询直接拦截，大幅节约向量计算与下层数据库 RU',
          },
          {
            name: 'L2: PostgreSQL + pgvector',
            role: '关系型语义检索',
            status: 'HIT (3 条结果)',
            latencyMs: 28.5,
            speedupRatio: '5x 加速',
            note: '支持带复杂 SQL 元数据过滤（Pre-Filter）的精确近邻查询',
          },
          {
            name: 'L3: Cosmos DB / Azure AI Search',
            role: '海量全局向量底座',
            status: 'HIT (全量召回)',
            latencyMs: 138.2,
            speedupRatio: '基准',
            note: '承载海量古籍与非结构化长文多维 Embedding 检索',
          },
        ],
        filterComparison: {
          preFilter: {
            name: '预过滤 (Pre-Filter · 推荐最佳实践)',
            recalledCount: 3,
            results: [
              { author: '苏轼', title: '水调歌头·明月几时有', snippet: '明月几时有？把酒问青天...', score: 0.9412 },
              { author: '苏轼', title: '西江月·世事一场大梦', snippet: '世事一场大梦，人生几度秋凉...', score: 0.8845 },
              { author: '苏轼', title: '江城子·乙卯正月二十日夜记梦', snippet: '十年生死两茫茫，不思量...', score: 0.8521 },
            ],
            comment: '在向量距离计算前先根据 author=苏轼 限定检索空间，召回率 100%',
          },
          postFilter: {
            name: '后置过滤 (Post-Filter · 常见错误做法)',
            recalledCount: 1,
            results: [
              { author: '苏轼', title: '水调歌头·明月几时有', snippet: '明月几时有？把酒问青天...', score: 0.9412 },
            ],
            comment: '全局 Top-5 中被其他高频作者挤占，客户端过滤后仅余 1 条，召回率严重丢失！',
          },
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
          <span className="demo-badge">Day 2 下午 · AI-200</span>
          <h3>Demo 4：三层向量检索架构与预过滤最佳实践</h3>
          <p className="demo-desc">
            演示 AI 企业级数据底座：Redis 缓存极速层 (2ms) $\rightarrow$ PostgreSQL + pgvector 关系型向量检索 $\rightarrow$ Cosmos DB / AI Search 海量向量底座，并现场对比预过滤 vs 后置过滤召回率差异。
          </p>
        </div>
      </div>

      <div className="three-tier-controls">
        <div className="control-group">
          <label className="control-label">检索意象/诗词</label>
          <input
            type="text"
            className="demo-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="control-group">
          <label className="control-label">元数据过滤条件 (Author)</label>
          <input
            type="text"
            className="demo-input"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          />
        </div>

        <div className="control-toggles">
          <label className="toggle-switch">
            <input
              type="checkbox"
              checked={forceHit}
              onChange={(e) => {
                setForceHit(e.target.checked);
                handleSearch(e.target.checked);
              }}
            />
            <span className="slider"></span>
            <span className="toggle-text">
              {forceHit ? '⚡ 模拟第二次查询 (Redis 命中 HIT)' : '🔍 模拟首次查询 (Redis 未命中 MISS)'}
            </span>
          </label>
        </div>

        <button className="demo-action-btn" onClick={() => handleSearch(forceHit)} disabled={loading}>
          {loading ? '正在查询三层向量架构...' : '▶ 执行三层检索对比'}
        </button>
      </div>

      {data && (
        <div className="three-tier-results">
          {/* 三层架构时延对比 */}
          <div className="tier-cards-container">
            <h4>三层架构分层响应耗时瀑布图</h4>
            <div className="tier-cards-grid">
              {data.tiers.map((t, i) => (
                <div key={i} className="tier-card">
                  <div className="tier-header">
                    <span className="tier-name">{t.name}</span>
                    <span className={`tier-badge ${t.status.includes('HIT') ? 'hit' : 'miss'}`}>
                      {t.status}
                    </span>
                  </div>
                  <div className="tier-role">{t.role}</div>
                  <div className="tier-metric">
                    <span className="latency-number">{t.latencyMs}</span>
                    <span className="unit">ms</span>
                    <span className="speedup">{t.speedupRatio}</span>
                  </div>
                  <div className="tier-note">{t.note}</div>
                </div>
              ))}
            </div>
          </div>

          {/* 预过滤 vs 后置过滤对比 */}
          {data.filterComparison && (
            <div className="filter-comparison-card">
              <h4>🎯 预过滤 (Pre-Filter) 与后置过滤 (Post-Filter) 召回率现场对比</h4>
              <p className="filter-subtitle">
                在 978 首唐宋诗词语料中，当指定检索作者（如「苏轼」或「白居易」）时两者的显著差异：
              </p>

              <div className="filter-cards-split">
                <div className="filter-box good">
                  <div className="box-header">
                    <strong>✅ {data.filterComparison.preFilter.name}</strong>
                    <span className="count-tag">召回 {data.filterComparison.preFilter.recalledCount} 首</span>
                  </div>
                  <p className="box-comment">{data.filterComparison.preFilter.comment}</p>
                  <ul className="recalled-list">
                    {data.filterComparison.preFilter.results.map((r, idx) => (
                      <li key={idx}>
                        <strong>《{r.title}》</strong> - {r.snippet} (相似度 {r.score})
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="filter-box bad">
                  <div className="box-header">
                    <strong>❌ {data.filterComparison.postFilter.name}</strong>
                    <span className="count-tag warn">仅召回 {data.filterComparison.postFilter.recalledCount} 首</span>
                  </div>
                  <p className="box-comment">{data.filterComparison.postFilter.comment}</p>
                  <ul className="recalled-list">
                    {data.filterComparison.postFilter.results.map((r, idx) => (
                      <li key={idx}>
                        <strong>《{r.title}》</strong> - {r.snippet} (相似度 {r.score})
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import Demo1PromptFlowPanel from './Demo1PromptFlowPanel';
import Demo2AgentPanel from './Demo2AgentPanel';
import Demo3AsyncQueuePanel from './Demo3AsyncQueuePanel';
import Demo4ThreeTierPanel from './Demo4ThreeTierPanel';
import Demo5MultimodalDocPanel from './Demo5MultimodalDocPanel';
import Demo6ObservabilityPanel from './Demo6ObservabilityPanel';

export type DemoTab = 'demo1' | 'demo2' | 'demo3' | 'demo4' | 'demo5' | 'demo6';

interface DemoMeta {
  id: DemoTab;
  number: string;
  title: string;
  subtitle: string;
  dayBadge: string;
}

const DEMOS: DemoMeta[] = [
  {
    id: 'demo1',
    number: 'Demo 1',
    title: 'Prompt Flow + RAG',
    subtitle: '提示工程与质量评估',
    dayBadge: 'Day 1 上午',
  },
  {
    id: 'demo2',
    number: 'Demo 2',
    title: 'Foundry Agent 智能体',
    subtitle: '工具调用与思考闭环',
    dayBadge: 'Day 1 下午',
  },
  {
    id: 'demo3',
    number: 'Demo 3',
    title: '容器化与异步削峰',
    subtitle: 'ACA + Service Bus 202',
    dayBadge: 'Day 2 上午',
  },
  {
    id: 'demo4',
    number: 'Demo 4',
    title: '三层向量检索架构',
    subtitle: 'Redis 2ms + 预过滤',
    dayBadge: 'Day 2 下午',
  },
  {
    id: 'demo5',
    number: 'Demo 5',
    title: '多模态与文档理解',
    subtitle: '看图赋诗 + 古籍入库闭环',
    dayBadge: 'Day 3 上午',
  },
  {
    id: 'demo6',
    number: 'Demo 6',
    title: '安全治理与可观测性',
    subtitle: 'Key Vault + OTel + KQL',
    dayBadge: 'Day 3 下午',
  },
];

export default function DemoHub() {
  const [activeDemo, setActiveDemo] = useState<DemoTab>('demo1');

  return (
    <div className="demo-hub-container">
      {/* 演示工作台顶部总览 */}
      <div className="demo-hub-banner">
        <div className="hub-info">
          <h2>Azure AI 应用开发与云架构实战 · 教学演示工作台</h2>
          <p>
            涵盖微软 AI-103（应用与 Agent 开发）与 AI-200（云解决方案架构）三天精讲全部 6 个核心实操 Demo。
          </p>
        </div>
        <div className="hub-status-badge">
          <span className="live-dot" />
          <span>Azure AI Native 模式</span>
        </div>
      </div>

      {/* 6 大 Demo 导航栏卡片 */}
      <div className="demo-nav-grid">
        {DEMOS.map((d) => (
          <button
            key={d.id}
            className={`demo-nav-card ${activeDemo === d.id ? 'active' : ''}`}
            onClick={() => setActiveDemo(d.id)}
          >
            <div className="card-top">
              <span className="card-day">{d.dayBadge}</span>
              <span className="card-number">{d.number}</span>
            </div>
            <div className="card-title">{d.title}</div>
            <div className="card-sub">{d.subtitle}</div>
          </button>
        ))}
      </div>

      {/* 激活的 Demo 内容区 */}
      <div className="active-demo-content">
        {activeDemo === 'demo1' && <Demo1PromptFlowPanel />}
        {activeDemo === 'demo2' && <Demo2AgentPanel />}
        {activeDemo === 'demo3' && <Demo3AsyncQueuePanel />}
        {activeDemo === 'demo4' && <Demo4ThreeTierPanel />}
        {activeDemo === 'demo5' && <Demo5MultimodalDocPanel />}
        {activeDemo === 'demo6' && <Demo6ObservabilityPanel />}
      </div>
    </div>
  );
}

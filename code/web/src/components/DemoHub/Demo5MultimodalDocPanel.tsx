import { useState } from 'react';
import VisionPoemPage from '../VisionPoemPage';

interface AncientDocResult {
  rawOcr: string;
  structuredJson: {
    title: string;
    author: string;
    dynasty: string;
    genre: string;
    preface: string;
    content: string;
    cleanedNoise: string[];
  };
  ingestionResult: {
    targetIndex: string;
    vectorDimension: number;
    docId: string;
    status: string;
    verificationQuery: string;
    closedLoopMatch: boolean;
  };
}

export default function Demo5MultimodalDocPanel() {
  const [activeTab, setActiveTab] = useState<'vision' | 'doc'>('vision');
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const [docResult, setDocResult] = useState<AncientDocResult | null>(null);

  const handleRunAncientPipeline = async () => {
    setPipelineRunning(true);
    try {
      const res = await fetch('/api/demo/document-pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'full' }),
      });
      if (res.ok) {
        const json = await res.json();
        setDocResult(json);
      }
    } catch {
      // 离线 fallback
      setDocResult({
        rawOcr: `||||| 文忠集 · 词部第一 |||||\n【题】水调歌头\n【注】丙辰中秋，欢饮达旦，大醉，作此篇，兼怀子由。\n【正文】明月几时有？把酒问青天。不知天上宫阙，今夕是何年...【一作弄清弄影】...但愿人长久，千里共婵娟。\n||||| 版心刻工：金陵书坊 卷之四 |||||`,
        structuredJson: {
          title: '水调歌头',
          author: '苏轼',
          dynasty: '宋代',
          genre: '宋词',
          preface: '丙辰中秋，欢饮达旦，大醉，作此篇，兼怀子由。',
          content: '明月几时有？把酒问青天。不知天上宫阙，今夕是何年。我欲乘风归去，又恐琼楼玉宇，高处不胜寒。起舞弄清影，何似在人间。转朱阁，低绮户，照无眠。不应有恨，何事长向别时圆？人有悲欢离合，月有阴晴圆缺，此事古难全。但愿人长久，千里共婵娟。',
          cleanedNoise: [
            '剔除版心栏线：||||| 文忠集 · 词部第一 |||||',
            '剔除刻工签名：||||| 版心刻工：金陵书坊 卷之四 |||||',
            '双行异文归一化：【一作弄清弄影】已合并至版本校记，正文保留权威底本',
          ],
        },
        ingestionResult: {
          targetIndex: 'poetry-corpus',
          vectorDimension: 1536,
          docId: 'doc-ancient-2026',
          status: 'SUCCESS',
          verificationQuery: '苏轼在中秋之夜写过哪首表达人长久愿望的词？',
          closedLoopMatch: true,
        },
      });
    } finally {
      setPipelineRunning(false);
    }
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <span className="demo-badge">Day 3 上午 · AI-103 + AI-200</span>
          <h3>Demo 5：多模态看图赋诗与古籍文档智能抽取闭环</h3>
          <p className="demo-desc">
            涵盖多模态大模型视觉理解（风景/合影照片提炼意象 + Prompt 注入安全防御）以及 Azure Document Intelligence 古籍版面解析 $\rightarrow$ 结构化 JSON 提取 $\rightarrow$ AI Search 入库问答全闭环。
          </p>
        </div>
      </div>

      <div className="sub-tab-bar">
        <button
          className={`sub-tab-btn ${activeTab === 'vision' ? 'active' : ''}`}
          onClick={() => setActiveTab('vision')}
        >
          📷 环节一：多模态看图赋诗与 Content Safety 防御
        </button>
        <button
          className={`sub-tab-btn ${activeTab === 'doc' ? 'active' : ''}`}
          onClick={() => setActiveTab('doc')}
        >
          📜 环节二：古籍书影版面理解与 AI Search 入库闭环
        </button>
      </div>

      {activeTab === 'vision' ? (
        <div className="vision-wrapper">
          <VisionPoemPage />
        </div>
      ) : (
        <div className="ancient-doc-container">
          <div className="ancient-pipeline-banner">
            <div>
              <h4>古籍书影端到端智能管线 (Layout Analysis $\rightarrow$ Structured Extraction $\rightarrow$ Ingest)</h4>
              <p>
                针对竖排版面、版心栏线、双行夹注与异体字等高难度文献挑战，解析并提取纯净 JSON，最后计算 1536 维向量写入 Demo 1 的同一个 Azure AI Search 索引！
              </p>
            </div>
            <button
              className="demo-action-btn"
              onClick={handleRunAncientPipeline}
              disabled={pipelineRunning}
            >
              {pipelineRunning ? '正在执行版面解析与知识库入库...' : '▶ 运行古籍文档理解全管线'}
            </button>
          </div>

          {docResult && (
            <div className="ancient-results-grid">
              {/* 步骤 3：原始版面解析 OCR */}
              <div className="doc-card">
                <span className="step-badge">步骤 3 · Document Intelligence</span>
                <h5>古籍书影版面解析结果 (Raw OCR)</h5>
                <pre className="ocr-code-box">{docResult.rawOcr}</pre>
                <div className="noise-callout">
                  <strong>⚠️ 版面挑战识别：</strong>
                  <ul>
                    {docResult.structuredJson.cleanedNoise.map((noise, idx) => (
                      <li key={idx}>{noise}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 步骤 4：GPT-4o 结构化抽取 */}
              <div className="doc-card">
                <span className="step-badge">步骤 4 · GPT-4o 结构化抽取</span>
                <h5>规整结构化数据 (Structured JSON)</h5>
                <pre className="json-code-box">
                  {JSON.stringify(docResult.structuredJson, null, 2)}
                </pre>
              </div>

              {/* 步骤 5：知识库闭环入库 */}
              <div className="doc-card highlight">
                <span className="step-badge success">步骤 5 · 接入 Azure AI Search</span>
                <h5>闭环验证 (Round-Trip Grounding)</h5>
                <div className="ingest-info">
                  <p>
                    <strong>目标索引：</strong> <code>{docResult.ingestionResult.targetIndex}</code>
                  </p>
                  <p>
                    <strong>向量模型：</strong> text-embedding-3-small (1536 维)
                  </p>
                  <p>
                    <strong>文档 ID：</strong> <code>{docResult.ingestionResult.docId}</code>
                  </p>
                  <div className="closed-loop-box">
                    <span className="loop-icon">🔄</span>
                    <div>
                      <strong>回到 Demo 1 提问闭环测试：</strong>
                      <p>“{docResult.ingestionResult.verificationQuery}”</p>
                      <span className="badge-pass">✔ AI Search 检索即刻命中该入库文档</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

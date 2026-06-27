import React from 'react';
import PoemRenderer from './PoemRenderer';
import AIAssistantCard from './AIAssistantCard';
import type { CheckResult } from '../types';

interface ResultsPanelProps {
  result: CheckResult | null;
  poetryText: string;
  geminiApiKey: string;
  onApiKeyChange: (key: string) => void;
  onApplyPoem: (poem: string) => void;
}

const ResultsPanel: React.FC<ResultsPanelProps> = ({
  result,
  poetryText,
  geminiApiKey,
  onApiKeyChange,
  onApplyPoem,
}) => {
  return (
    <section className="glass-card" style={{ gap: '1.25rem' }}>
      <div className="card-title">
        <span>校验报告</span>
        {result && (
          <span className={result.isValid ? 'badge-valid' : 'badge-invalid'}>
            {result.isValid ? '● 格律合格' : '▲ 尚存出律'}
          </span>
        )}
      </div>

      {result ? (
        <div className="analysis-scroll">
          {/* Overall Type Info */}
          <div className="rhyme-info-panel">
            <div>
              <span style={{ color: 'var(--text-muted)', marginRight: '0.5rem' }}>识别款式:</span>
              <span style={{ fontWeight: 600 }}>{result.title}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', marginRight: '0.5rem' }}>所押韵部:</span>
              <span className="rhyme-group-tag">{result.rhymeGroup}</span>
            </div>
          </div>

          {/* Poem Visual rendering */}
          <PoemRenderer result={result} />

          {/* Error logs */}
          {result.errors.length > 0 ? (
            <div>
              <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', fontWeight: 600 }}>
                详细错误与声律警告：
              </div>
              <div className="error-list">
                {result.errors.map((err, errIdx) => (
                  <div key={errIdx} className="error-item">
                    <span className="error-icon">⚠️</span>
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', color: 'var(--tone-ping)', padding: '1rem 0', fontSize: '0.95rem' }}>
              🎉 妙哉！整首诗声律工整，押韵和谐，符合近体诗格律规范。
            </div>
          )}

          {/* AI Poetry Assistant Card */}
          <AIAssistantCard
            poetryText={poetryText}
            result={result}
            geminiApiKey={geminiApiKey}
            onApiKeyChange={onApiKeyChange}
            onApplyPoem={onApplyPoem}
          />

          {/* Legend */}
          <div className="legenda">
            <div className="legenda-item">
              <div className="legenda-color" style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)' }} />
              <span>合律</span>
            </div>
            <div className="legenda-item">
              <div className="legenda-color" style={{ background: 'rgba(192, 132, 252, 0.15)', border: '1px solid rgba(192, 132, 252, 0.5)' }} />
              <span>拗救</span>
            </div>
            <div className="legenda-item">
              <div className="legenda-color" style={{ background: 'rgba(248, 113, 113, 0.15)', border: '1px solid rgba(248, 113, 113, 0.5)' }} />
              <span>出律</span>
            </div>
            <div className="legenda-item">
              <div className="legenda-color" style={{ background: 'rgba(251, 191, 36, 0.15)', border: '1px solid rgba(251, 191, 36, 0.5)' }} />
              <span>失对/粘</span>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '4rem 0' }}>
          等待输入诗词内容...
        </div>
      )}
    </section>
  );
};

export default ResultsPanel;

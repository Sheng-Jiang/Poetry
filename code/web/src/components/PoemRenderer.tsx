import React from 'react';
import type { CheckResult } from '@poetry/core';

interface PoemRendererProps {
  result: CheckResult;
}

const PoemRenderer: React.FC<PoemRendererProps> = ({ result }) => {
  return (
    <div className="poem-rendering">
      {result.lines.map((line, rIdx) => (
        <div key={rIdx} className="poem-line">
          {line.chars.map((charCell, cIdx) => (
            <div
              key={cIdx}
              className={`char-box status-${charCell.status}`}
            >
              <span className="char-literal">{charCell.char}</span>
              <span
                className={`char-indicator ind-${charCell.pingshuiTones.includes('平') ? 'ping' : 'ze'
                  }`}
              >
                {charCell.pingshuiTones.length > 0
                  ? charCell.pingshuiTones.join('/')
                  : '通'}
              </span>

              {/* Hover Tooltip Details */}
              <div className="char-tooltip">
                <strong style={{ color: 'var(--accent-gold)' }}>
                  字: {charCell.char}
                </strong>
                <div style={{ marginTop: '0.25rem' }}>
                  期望声律: <strong>{charCell.expected}</strong>
                </div>
                <div>
                  平水韵声: {charCell.pingshuiTones.join('/') || '未收录 (通)'}
                </div>
                <div>
                  古音属性: {charCell.actualTones.join('/') || '无'}
                </div>
                {charCell.message && (
                  <div style={{ marginTop: '0.5rem', color: '#ffedd5', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '0.25rem' }}>
                    {charCell.message}
                  </div>
                )}
              </div>
            </div>
          ))}
          {/* Render punctuation line ending */}
          <span style={{ fontSize: '1.5rem', color: 'var(--text-muted)', alignSelf: 'center', marginLeft: '0.25rem' }}>
            {rIdx % 2 === 0 ? '，' : '。'}
          </span>
        </div>
      ))}
    </div>
  );
};

export default PoemRenderer;

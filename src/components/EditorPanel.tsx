import React from 'react';
import type { Template } from '../types';

interface EditorPanelProps {
  poetryText: string;
  activeTemplate: number;
  isProseDetected: boolean;
  templates: Template[];
  onTextChange: (text: string) => void;
  onTemplateClick: (index: number) => void;
  onClear: () => void;
  onRecheck: () => void;
  onQuickConvert: () => void;
}

const EditorPanel: React.FC<EditorPanelProps> = ({
  poetryText,
  activeTemplate,
  isProseDetected,
  templates,
  onTextChange,
  onTemplateClick,
  onClear,
  onRecheck,
  onQuickConvert,
}) => {
  return (
    <section className="glass-card">
      <div className="card-title">
        <span>诗词输入与模板</span>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>支持五/七言绝句及律诗</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>经典范例：</span>
        <div className="template-grid">
          {templates.map((tpl, idx) => (
            <div
              key={idx}
              className={`template-card ${activeTemplate === idx ? 'active' : ''}`}
              onClick={() => onTemplateClick(idx)}
            >
              <div className="template-title">{tpl.name}</div>
              <div className="template-desc">{tpl.desc}</div>
            </div>
          ))}
        </div>
      </div>

      <textarea
        className="poetry-textarea"
        placeholder="请在此处输入您的诗作（例如：白日依山尽，黄河入海流...）"
        value={poetryText}
        onChange={(e) => onTextChange(e.target.value)}
      />

      {isProseDetected && (
        <div className="ai-detect-banner">
          <span>💡 检测到现代随笔或情感文字，是否使用 AI 智能转化器将其转为格律古诗？</span>
          <button onClick={onQuickConvert}>立即转化</button>
        </div>
      )}

      <div className="action-row">
        <button className="btn-secondary" onClick={onClear}>
          清空
        </button>
        <button className="btn-primary" onClick={onRecheck}>
          重新校验
        </button>
      </div>
    </section>
  );
};

export default EditorPanel;

import React, { useState } from 'react';
import type { Template, PoemForm, Intent } from '@poetry/core';
import { PROSE_CHAR_LIMIT } from '@poetry/core';
import { IS_HUNYUAN } from '../services/aiProvider';

interface FormButton {
  form: PoemForm;
  short: string;
  full: string;
}

const FORM_BUTTONS: FormButton[] = [
  { form: '5-jueju', short: '五绝', full: '五言绝句 · 20 字' },
  { form: '7-jueju', short: '七绝', full: '七言绝句 · 28 字' },
  { form: '5-lushi', short: '五律', full: '五言律诗 · 40 字' },
  { form: '7-lushi', short: '七律', full: '七言律诗 · 56 字' },
];

interface SmartComposerProps {
  inputText: string;
  intent: Intent;
  apiKey: string;
  templates: Template[];
  onTextChange: (text: string) => void;
  onApiKeyChange: (key: string) => void;
  onGenerate: (form: PoemForm) => void;
}

/**
 * The single intelligent input box. It reads the user's intent live and steers
 * them toward the right next step — 校验格律 for complete poems, or AI 赋诗 for
 * free-form prose / moods.
 */
const SmartComposer: React.FC<SmartComposerProps> = ({
  inputText,
  intent,
  apiKey,
  templates,
  onTextChange,
  onApiKeyChange,
  onGenerate,
}) => {
  const [showGenerator, setShowGenerator] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const generatorVisible =
    intent.kind === 'prose' || (intent.kind === 'poem' && showGenerator);
  const suggestedForm: PoemForm =
    intent.kind === 'poem' ? intent.formInfo.form : '7-jueju';

  return (
    <section className="glass-card composer-card">
      <div className="card-title">
        <span>智能诗笺</span>
        <span className="composer-hint">写下心情 · 画面 · 随想，或直接粘贴一首诗</span>
      </div>

      <textarea
        className="poetry-textarea composer-textarea"
        placeholder="例如：「夜里下着雨，我忽然很想家」&#10;——或直接输入一首诗，如「白日依山尽，黄河入海流……」"
        value={inputText}
        onChange={(e) => onTextChange(e.target.value)}
      />

      {/* Live intent banner */}
      <div className={`intent-banner intent-${intent.kind}`}>
        {intent.kind === 'empty' && (
          <span className="intent-msg">
            ✍️ 输入一段文字，我来判断该为你「赋诗」还是「校验格律」。
          </span>
        )}
        {intent.kind === 'prose' && (
          <span className="intent-msg">
            ✨ 检测到自由抒发（{intent.charCount} 字）——选一种诗体，让 AI 为你赋诗并自动校验格律。
          </span>
        )}
        {intent.kind === 'poem' && (
          <span className="intent-msg">
            ✓ 这看起来是一首 <strong>{intent.formInfo.label}</strong>（{intent.charCount} 字）——已在下方为你逐字校验格律。
          </span>
        )}
        {intent.kind === 'too-long' && (
          <span className="intent-msg intent-warn">
            ⚠️ 文字偏长（{intent.charCount} 字，建议不超过 {PROSE_CHAR_LIMIT} 字）。精简后我便可为你赋诗。
          </span>
        )}
      </div>

      {/* For a recognized poem, offer to instead rewrite it via AI */}
      {intent.kind === 'poem' && !showGenerator && (
        <button className="link-button" onClick={() => setShowGenerator(true)}>
          ✨ 其实只是随感？让 AI 把它重写为格律诗 ➔
        </button>
      )}

      {/* Generator: form chooser (AI 赋诗 works out of the box; key is optional) */}
      {generatorVisible && (
        <div className="generator-area">
          <span className="generator-label">
            {intent.kind === 'poem' ? '重写为：' : '选择诗体：'}
          </span>
          <div className="form-button-row">
            {FORM_BUTTONS.map((b) => (
              <button
                key={b.form}
                className={`form-button ${
                  b.form === suggestedForm ? 'form-button-suggested' : ''
                }`}
                title={b.full}
                onClick={() => onGenerate(b.form)}
              >
                {b.short}
              </button>
            ))}
          </div>

          {!IS_HUNYUAN && (
            <>
              {/* Optional: let power users supply their own key (bypasses the shared quota) */}
              <button className="link-button" onClick={() => setShowKey((v) => !v)}>
                {apiKey.trim()
                  ? '✓ 正在使用自定义 API Key（点此修改）'
                  : '高级：使用自己的 Gemini API Key（可选）'}
              </button>
              {showKey && (
                <div className="apikey-row">
                  <p className="apikey-hint">
                    填入后将直接调用你自己的 Gemini 额度（仅保存在本地浏览器），不占用公共次数限制：
                  </p>
                  <div className="apikey-input-row">
                    <input
                      type="password"
                      className="ai-input"
                      placeholder="输入 Gemini API Key（留空则使用公共服务）"
                      value={apiKey}
                      onChange={(e) => onApiKeyChange(e.target.value)}
                    />
                    <a
                      href="https://aistudio.google.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      获取免费 Key ➔
                    </a>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Collapsible classic examples */}
      <div className="templates-zone">
        <button
          className="link-button"
          onClick={() => setShowTemplates((v) => !v)}
        >
          {showTemplates ? '收起经典范例 ▲' : '试试经典范例 ▼'}
        </button>
        {showTemplates && (
          <div className="template-grid">
            {templates.map((tpl, idx) => (
              <div
                key={idx}
                className="template-card"
                onClick={() => {
                  onTextChange(tpl.content);
                  setShowGenerator(false);
                }}
              >
                <div className="template-title">{tpl.name}</div>
                <div className="template-desc">{tpl.desc}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default SmartComposer;

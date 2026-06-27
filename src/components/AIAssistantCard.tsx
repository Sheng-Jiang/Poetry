import React, { useState, useEffect, useCallback } from 'react';
import MarkdownRenderer from './MarkdownRenderer';
import { detectMood } from '../services/geminiService';
import { runAgenticLoop } from '../services/agenticLoop';
import { extractPoem } from '../utils/poemParser';
import type { PoemForm, CheckResult, AgenticLoopProgress } from '../types';

interface AIAssistantCardProps {
  poetryText: string;
  result: CheckResult | null;
  geminiApiKey: string;
  onApiKeyChange: (key: string) => void;
  onApplyPoem: (poem: string) => void;
}

const AIAssistantCard: React.FC<AIAssistantCardProps> = ({
  poetryText,
  result,
  geminiApiKey,
  onApiKeyChange,
  onApplyPoem,
}) => {
  const [detectedMood, setDetectedMood] = useState('');
  const [isDetectingMood, setIsDetectingMood] = useState(false);
  const [selectedForm, setSelectedForm] = useState<PoemForm>('7-jueju');
  const [generationError, setGenerationError] = useState('');

  // Agentic loop state
  const [loopProgress, setLoopProgress] = useState<AgenticLoopProgress | null>(null);
  const [isLoopRunning, setIsLoopRunning] = useState(false);
  const [loopFinished, setLoopFinished] = useState(false);
  const [finalMarkdown, setFinalMarkdown] = useState('');

  // Reset state when input changes
  useEffect(() => {
    setDetectedMood('');
    setLoopProgress(null);
    setIsLoopRunning(false);
    setLoopFinished(false);
    setFinalMarkdown('');
    setGenerationError('');
  }, [poetryText]);

  // Debounced mood detection
  useEffect(() => {
    if (result && !result.isValid && poetryText.trim().length > 5 && geminiApiKey.trim()) {
      const timeout = setTimeout(async () => {
        setIsDetectingMood(true);
        try {
          const mood = await detectMood(geminiApiKey, poetryText);
          setDetectedMood(mood);
        } catch {
          // Silently fail mood detection
        } finally {
          setIsDetectingMood(false);
        }
      }, 1200);
      return () => clearTimeout(timeout);
    }
  }, [result, poetryText, geminiApiKey]);

  const handleProgressUpdate = useCallback((progress: AgenticLoopProgress) => {
    setLoopProgress(progress);
  }, []);

  const handleStartAgenticLoop = async () => {
    if (!poetryText.trim() || !geminiApiKey.trim()) {
      setGenerationError('请输入您的 Gemini API Key');
      return;
    }

    localStorage.setItem('gemini_api_key', geminiApiKey);
    setIsLoopRunning(true);
    setLoopFinished(false);
    setGenerationError('');
    setLoopProgress(null);
    setFinalMarkdown('');

    try {
      const loopResult = await runAgenticLoop(
        geminiApiKey,
        poetryText,
        selectedForm,
        handleProgressUpdate
      );

      setFinalMarkdown(loopResult.fullMarkdown);
      setLoopFinished(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '生成失败，请检查 API Key 或网络连接。';
      setGenerationError(message);
    } finally {
      setIsLoopRunning(false);
    }
  };

  const handleApply = () => {
    const markdown = finalMarkdown || loopProgress?.streamedMarkdown || '';
    const poem = extractPoem(markdown);
    if (poem) {
      onApplyPoem(poem);
    } else {
      setGenerationError('未能提取出格律诗句，请确保生成结果包含「### 格律诗作」章节');
    }
  };

  // Don't render if there's no meaningful text
  if (poetryText.trim().length <= 5) return null;

  // Compute progress bar percentage
  const getProgressPercent = (): number => {
    if (!loopProgress) return 0;
    const { currentRound, maxRounds, status } = loopProgress;
    if (status === 'done') return 100;
    // Each round has: generating/fixing (half) + verifying (half)
    const roundProgress = status === 'verifying' ? 0.8 : 0.4;
    return Math.min(95, ((currentRound - 1 + roundProgress) / maxRounds) * 100);
  };

  const getProgressBarClass = (): string => {
    if (!loopProgress) return '';
    switch (loopProgress.status) {
      case 'done': return 'progress-success';
      case 'failed': return 'progress-failed';
      case 'fixing': return 'progress-fixing';
      default: return 'progress-active';
    }
  };

  return (
    <div id="ai-assistant-card" className="ai-assistant-card">
      <div className="ai-assistant-header">
        <span>✨ AI 意境赋诗助手</span>
      </div>

      {!geminiApiKey ? (
        /* API Key Input */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            想要解锁 AI 自动读取意境并为您赋诗功能，请输入您的 Gemini API Key：
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="password"
              className="ai-input"
              style={{ maxWidth: '300px' }}
              placeholder="输入 Gemini API Key"
              value={geminiApiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
            />
            <a href="https://aistudio.google.com/" target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
              获取免费 Key ➔
            </a>
          </div>
        </div>
      ) : isDetectingMood ? (
        /* Mood Detection Loading */
        <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className="generating-indicator" style={{ width: '12px', height: '12px' }} />
          <span>正在潜心读懂您的文字意境...</span>
        </div>
      ) : detectedMood ? (
        /* Mood Detected — Show generation controls */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-primary)', lineHeight: 1.5 }}>
            你的输入不合格律，但我读出了其中的 <strong>"{detectedMood}"</strong>。你希望我根据它为您赋诗一首吗？
          </p>

          {/* Controls — only when not running and not finished */}
          {!isLoopRunning && !loopFinished && (
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>目标诗体：</span>
              <select
                className="ai-select"
                style={{ width: 'auto', padding: '0.25rem 0.5rem', fontSize: '0.8rem' }}
                value={selectedForm}
                onChange={(e) => setSelectedForm(e.target.value as PoemForm)}
              >
                <option value="5-jueju">五言绝句</option>
                <option value="7-jueju">七言绝句</option>
                <option value="5-lushi">五言律诗</option>
                <option value="7-lushi">七言律诗</option>
              </select>
              <button
                className="pulse-glow-button"
                style={{ padding: '0.35rem 1rem', fontSize: '0.85rem' }}
                onClick={handleStartAgenticLoop}
              >
                开始赋诗 (自动校验)
              </button>
            </div>
          )}

          {generationError && (
            <p style={{ color: 'var(--tone-ze)', fontSize: '0.8rem' }}>⚠️ {generationError}</p>
          )}

          {/* Progress Bar + Output (during and after agentic loop) */}
          {(isLoopRunning || loopFinished) && loopProgress && (
            <div className="agentic-loop-panel">
              {/* ── Progress Bar ── */}
              <div className="agentic-progress-container">
                <div className="agentic-progress-track">
                  <div
                    className={`agentic-progress-fill ${getProgressBarClass()}`}
                    style={{ width: `${getProgressPercent()}%` }}
                  />
                </div>
                <div className="agentic-progress-label">
                  {isLoopRunning && (
                    <span className="generating-indicator" style={{ width: '10px', height: '10px' }} />
                  )}
                  <span>{loopProgress.message}</span>
                </div>

                {/* Round dots */}
                <div className="agentic-round-dots">
                  {Array.from({ length: loopProgress.maxRounds }, (_, i) => {
                    const roundNum = i + 1;
                    const iteration = loopProgress.iterations.find(it => it.round === roundNum);
                    let dotClass = 'dot-pending';
                    if (iteration) {
                      dotClass = iteration.isValid ? 'dot-valid' : 'dot-invalid';
                    } else if (roundNum === loopProgress.currentRound && isLoopRunning) {
                      dotClass = 'dot-active';
                    }
                    return (
                      <div key={roundNum} className={`round-dot ${dotClass}`} title={`第 ${roundNum} 轮`}>
                        <span className="dot-number">{roundNum}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Streamed / Final Markdown Content */}
              {(loopProgress.streamedMarkdown || finalMarkdown) && (
                <div className="agentic-output">
                  <MarkdownRenderer content={finalMarkdown || loopProgress.streamedMarkdown} />
                </div>
              )}

              {/* Action buttons — after loop finishes */}
              {!isLoopRunning && loopFinished && (
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <button className="btn-apply" onClick={handleApply}>
                    {loopProgress.status === 'done'
                      ? '一键替换为这首诗 (将自动重新校验) ➔'
                      : '使用最佳结果替换 (仍有声律问题) ➔'
                    }
                  </button>
                  <button
                    className="btn-secondary"
                    style={{ padding: '0.4rem 0.75rem', fontSize: '0.85rem' }}
                    onClick={handleStartAgenticLoop}
                  >
                    🔄 重新生成
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* No mood detected yet */
        <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          输入一段表达情感或景物的长文以启用 AI 意境识别...
        </p>
      )}
    </div>
  );
};

export default AIAssistantCard;

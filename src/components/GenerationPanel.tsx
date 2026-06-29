import React, { useState, useEffect, useRef, useCallback } from 'react';
import MarkdownRenderer from './MarkdownRenderer';
import { runAgenticLoop } from '../services/agenticLoop';
import { detectMood, logGeneration } from '../services/geminiService';
import { extractPoem } from '../utils/poemParser';
import { FORM_LABELS } from '../types';
import type { PoemForm, AgenticLoopProgress, PoemReference } from '../types';

interface GenerationPanelProps {
  sourceText: string;
  form: PoemForm;
  apiKey: string;
  onApplyPoem: (poem: string) => void;
}

/**
 * Runs the agentic generate→verify→fix loop automatically as soon as it mounts
 * for a given (sourceText, form). The parent remounts it (via a changing `key`)
 * whenever a new generation is requested. The finished poem can be pushed back
 * into the composer for live 格律 re-checking.
 */
const GenerationPanel: React.FC<GenerationPanelProps> = ({
  sourceText,
  form,
  apiKey,
  onApplyPoem,
}) => {
  const [progress, setProgress] = useState<AgenticLoopProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [finalMarkdown, setFinalMarkdown] = useState('');
  const [error, setError] = useState('');
  const [mood, setMood] = useState('');
  const [references, setReferences] = useState<PoemReference[]>([]);
  const startedRef = useRef(false);

  const run = useCallback(async () => {
    setRunning(true);
    setFinished(false);
    setError('');
    setProgress(null);
    setFinalMarkdown('');
    setMood('');
    setReferences([]);

    // Mood detection runs alongside generation purely for a nicer headline.
    detectMood(apiKey, sourceText)
      .then(setMood)
      .catch(() => {});

    try {
      const result = await runAgenticLoop(apiKey, sourceText, form, setProgress);
      setFinalMarkdown(result.fullMarkdown);
      setReferences(result.references);
      setFinished(true);

      // HITL flywheel: record the full generate→verify→fix chain (best-effort).
      logGeneration({
        inputText: sourceText,
        form,
        finalPoem: result.finalPoem,
        fullMarkdown: result.fullMarkdown,
        iterations: result.iterations,
        totalRounds: result.totalRounds,
        isFullyValid: result.isFullyValid,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '生成失败，请稍后重试或检查网络连接。');
    } finally {
      setRunning(false);
    }
  }, [apiKey, sourceText, form]);

  // Kick off once on mount; guard against StrictMode's double-invoke.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    run();
  }, [run]);

  const handleApply = () => {
    const poem = extractPoem(finalMarkdown || progress?.streamedMarkdown || '');
    if (poem) {
      onApplyPoem(poem);
    } else {
      setError('未能提取出格律诗句，请确保生成结果包含「### 格律诗作」章节。');
    }
  };

  const getProgressPercent = (): number => {
    if (!progress) return 0;
    const { currentRound, maxRounds, status } = progress;
    if (status === 'done') return 100;
    const roundProgress = status === 'verifying' ? 0.8 : 0.4;
    return Math.min(95, ((currentRound - 1 + roundProgress) / maxRounds) * 100);
  };

  const getProgressBarClass = (): string => {
    switch (progress?.status) {
      case 'done':
        return 'progress-success';
      case 'failed':
        return 'progress-failed';
      case 'fixing':
        return 'progress-fixing';
      default:
        return 'progress-active';
    }
  };

  return (
    <section className="glass-card ai-assistant-card">
      <div className="ai-assistant-header">
        <span>✨ AI 意境赋诗 · {FORM_LABELS[form]}</span>
        {mood && <span className="mood-tag">读到的意境：「{mood}」</span>}
      </div>

      {error && <p className="generation-error">⚠️ {error}</p>}

      {progress && (
        <div className="agentic-loop-panel">
          <div className="agentic-progress-container">
            <div className="agentic-progress-rail">
              <div className="agentic-progress-track">
                <div
                  className={`agentic-progress-fill ${getProgressBarClass()}`}
                  style={{ width: `${getProgressPercent()}%` }}
                />
              </div>
              {/* 一马当先 — a horse gallops in place at the finish line. */}
              <span
                className={`progress-horse ${running ? 'is-galloping' : ''} ${
                  progress.status === 'done' ? 'has-arrived' : ''
                }`}
                aria-hidden="true"
              >
                <span className="progress-horse-body">🐎</span>
              </span>
            </div>
            <div className="agentic-progress-label">
              {running && (
                <span
                  className="generating-indicator"
                  style={{ width: '10px', height: '10px' }}
                />
              )}
              <span>{progress.message}</span>
            </div>

            <div className="agentic-round-dots">
              {Array.from({ length: progress.maxRounds }, (_, i) => {
                const roundNum = i + 1;
                const iteration = progress.iterations.find(
                  (it) => it.round === roundNum
                );
                let dotClass = 'dot-pending';
                if (iteration) {
                  dotClass = iteration.isValid ? 'dot-valid' : 'dot-invalid';
                } else if (roundNum === progress.currentRound && running) {
                  dotClass = 'dot-active';
                }
                return (
                  <div
                    key={roundNum}
                    className={`round-dot ${dotClass}`}
                    title={`第 ${roundNum} 轮`}
                  >
                    <span className="dot-number">{roundNum}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {(finalMarkdown || progress.streamedMarkdown) && (
            <div className="agentic-output">
              <MarkdownRenderer
                content={finalMarkdown || progress.streamedMarkdown}
              />
            </div>
          )}

          {finished && references.length > 0 && (
            <details className="rag-references">
              <summary>📜 本次创作借鉴的 {references.length} 句古人佳作（隔空对话）</summary>
              <ul>
                {references.map((r, i) => (
                  <li key={i}>
                    「{r.text}」
                    <span className="rag-ref-meta">
                      —— {r.dynasty}·{r.author}《{r.title}》
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {!running && finished && (
            <div className="generation-actions">
              <button className="btn-apply" onClick={handleApply}>
                {progress.status === 'done'
                  ? '放入诗笺并重新校验 ➔'
                  : '采用最佳结果并校验（仍有声律问题）➔'}
              </button>
              <button
                className="btn-secondary"
                style={{ padding: '0.4rem 0.75rem', fontSize: '0.85rem' }}
                onClick={run}
              >
                🔄 重新生成
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default GenerationPanel;

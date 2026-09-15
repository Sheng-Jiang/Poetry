import React, { useState } from 'react';
import { FORM_LABELS } from '@poetry/core';
import type { PoemForm } from '@poetry/core';
import { POETS, AZURE_MODELS } from '../services/poets';
import { runPoetGeneration, assignProviders } from '../services/poetsBattle';
import type { PoetState, BattleProvider } from '../services/poetsBattle';
import ShareButton from './ShareButton';
import { renderPoetShareCard, renderBattleShareCard } from '../services/shareImage';

interface CardState extends PoetState {
  isFlipped: boolean;
  shouldShake: boolean;
  provider: BattleProvider | null;
}

function getProviderLabel(provider: BattleProvider | null): string {
  if (!provider) return '';
  if (provider === 'gemini') return 'Gemini';
  if (provider === 'hunyuan') return '混元';
  const match = AZURE_MODELS.find((m) => m.id === provider);
  return match?.label ?? provider;
}

function getProviderClass(provider: BattleProvider | null): string {
  if (!provider) return '';
  return `provider-${provider.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

const INITIAL_STATES: Record<string, CardState> = {
  libai: { poetId: 'libai', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, provider: null },
  baijuyi: { poetId: 'baijuyi', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, provider: null },
  liqingzhao: { poetId: 'liqingzhao', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, provider: null },
  sushi: { poetId: 'sushi', status: 'idle', message: '待命', poem: '', isFullyValid: false, errors: [], rounds: 0, isFlipped: false, shouldShake: false, provider: null },
};

const PoetsBattlePage: React.FC = () => {
  const [inputText, setInputText] = useState('');
  const [form, setForm] = useState<PoemForm>('7-jueju');
  const [cards, setCards] = useState<Record<string, CardState>>(INITIAL_STATES);
  const [isFighting, setIsFighting] = useState(false);

  const handleStartBattle = async () => {
    if (!inputText.trim()) return;

    setIsFighting(true);
    const providers = assignProviders();

    // Reset card states
    const newStates: Record<string, CardState> = {};
    Object.keys(INITIAL_STATES).forEach((key) => {
      newStates[key] = {
        ...INITIAL_STATES[key],
        status: 'retrieving',
        message: '准备就绪…',
        provider: providers[key as keyof typeof providers],
      };
    });
    setCards(newStates);

    const poetsList = Object.keys(INITIAL_STATES) as Array<'libai' | 'baijuyi' | 'liqingzhao' | 'sushi'>;

    // Run parallel generations and await their completion
    await Promise.all(
      poetsList.map(async (poetId) => {
        try {
          await runPoetGeneration(
            inputText,
            poetId,
            providers[poetId],
            form,
            (progress: PoetState) => {
              setCards((prev) => ({
                ...prev,
                [poetId]: {
                  ...prev[poetId],
                  status: progress.status,
                  message: progress.message,
                  poem: progress.poem,
                  isFullyValid: progress.isFullyValid,
                  errors: progress.errors,
                  rounds: progress.rounds,
                },
              }));
            }
          );

          // Success: Shake and enable flip
          setCards((prev) => ({
            ...prev,
            [poetId]: {
              ...prev[poetId],
              status: 'done',
              shouldShake: true,
            },
          }));

          // Stop shaking after animation ends
          setTimeout(() => {
            setCards((prev) => ({
              ...prev,
              [poetId]: {
                ...prev[poetId],
                shouldShake: false,
              },
            }));
          }, 800);
        } catch {
          // Failed
          setCards((prev) => ({
            ...prev,
            [poetId]: {
              ...prev[poetId],
              status: 'failed',
              message: '此诗人今日灵感全无',
              shouldShake: true,
            },
          }));

          setTimeout(() => {
            setCards((prev) => ({
              ...prev,
              [poetId]: {
                ...prev[poetId],
                shouldShake: false,
              },
            }));
          }, 800);
        }
      })
    );

    setIsFighting(false);
  };

  const handleCardClick = (poetId: string) => {
    const card = cards[poetId];
    if (card.status !== 'done' && card.status !== 'failed') return;
    if (card.status === 'failed') return; // Cannot flip failed cards

    setCards((prev) => ({
      ...prev,
      [poetId]: {
        ...prev[poetId],
        isFlipped: !prev[poetId].isFlipped,
      },
    }));
  };

  return (
    <div className="battle-container">
      <div className="battle-intro">
        <h2 className="battle-title Noto-Serif-SC">诗人大比拼</h2>
        <p className="battle-subtitle">
          拟景绘意，群贤共竞。输入意境或画面，四位历史大诗人将齐聚一堂，在后台由 <strong>Gemini</strong> 与 <strong>混元</strong> 各随机驱策两位，进行同场竞技与声律校正。
        </p>
      </div>

      <div className="battle-input-panel">
        <div className="input-group">
          <label htmlFor="battle-prompt" className="input-label">意境景致 (200字以内):</label>
          <textarea
            id="battle-prompt"
            className="battle-textarea"
            placeholder="例如：夜深了，窗外下着小雨，我想起了远方的家人。"
            maxLength={200}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isFighting}
          />
          <div className="char-counter">{inputText.length}/200</div>
        </div>

        <div className="input-row">
          <div className="input-group">
            <label htmlFor="battle-form" className="input-label">比拼诗体:</label>
            <select
              id="battle-form"
              className="battle-select"
              value={form}
              onChange={(e) => setForm(e.target.value as PoemForm)}
              disabled={isFighting}
            >
              {Object.entries(FORM_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <button
            className="battle-btn"
            onClick={handleStartBattle}
            disabled={isFighting || !inputText.trim()}
          >
            {isFighting ? '切磋琢磨中…' : '群贤挥毫'}
          </button>
        </div>
      </div>

      <div className="battle-grid">
        {POETS.map((poet) => {
          const card = cards[poet.id];
          const isDone = card.status === 'done';
          const isFailed = card.status === 'failed';
          const isLoading = !isDone && !isFailed && card.status !== 'idle';
          
          return (
            <div
              key={poet.id}
              className={`battle-card ${card.isFlipped ? 'flipped' : ''} ${card.shouldShake ? 'shake' : ''} status-${card.status}`}
              onClick={() => handleCardClick(poet.id)}
              style={{ cursor: isDone ? 'pointer' : 'default' }}
            >
              <div className="card-inner">
                {/* Front Side */}
                <div className="card-front">
                  <div className="poet-avatar-wrapper">
                    <img src={poet.avatar} alt={poet.name} className="poet-avatar" />
                    {isLoading && <div className="card-loader-overlay"></div>}
                  </div>
                  <div className="card-info">
                    <div className="poet-header">
                      <h3 className="poet-name Noto-Serif-SC">{poet.name}</h3>
                      {card.provider && (
                        <span className={`provider-badge ${getProviderClass(card.provider)}`}>
                          {getProviderLabel(card.provider)}
                        </span>
                      )}
                    </div>
                    <p className="poet-status-msg">{card.message}</p>
                    
                    {isLoading && (
                      <div className="progress-bar-container">
                        <div className={`progress-bar-fill progress-${card.status}`}></div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Back Side */}
                <div className="card-back">
                  <div className="card-back-header">
                    <span className="poet-back-name Noto-Serif-SC">{poet.name} 吟作</span>
                    {card.provider && (
                      <span className={`provider-badge ${getProviderClass(card.provider)}`}>
                        {getProviderLabel(card.provider)}
                      </span>
                    )}
                  </div>
                  
                  <div className="card-back-body scrollable">
                    <div className="revealed-poem Noto-Serif-SC">
                      {card.poem.split('\n').map((line, idx) => (
                        <p key={idx} className="revealed-line">{line}</p>
                      ))}
                    </div>
                  </div>
                  
                  <div className="card-back-footer">
                    <span>点击卡片翻回面</span>
                    <span onClick={(e) => e.stopPropagation()}>
                      <ShareButton
                        className="share-icon-btn"
                        filename={`声律华章-${poet.name}-分享.png`}
                        shareTitle={`${poet.name}为你写的诗`}
                        shareText={`${poet.name}挥毫写下：\n${card.poem}`}
                        generate={() =>
                          renderPoetShareCard({ poet, prompt: inputText, poem: card.poem })
                        }
                      >
                        分享
                      </ShareButton>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {Object.values(cards).some((c) => c.status === 'done') && (
        <div className="battle-share-all">
          <ShareButton
            className="share-all-btn"
            filename="声律华章-诗人大比拼-分享.png"
            shareTitle="诗人大比拼"
            shareText={`四大诗人齐聚一堂，为你的意境挥毫：${inputText}`}
            generate={() =>
              renderBattleShareCard({
                prompt: inputText,
                entries: POETS.filter((p) => cards[p.id].status === 'done').map((p) => ({
                  poet: p,
                  poem: cards[p.id].poem,
                })),
              })
            }
          >
            分享全部
          </ShareButton>
        </div>
      )}
    </div>
  );
};

export default PoetsBattlePage;

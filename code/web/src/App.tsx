import { useState, useEffect } from 'react';
import { checkPoem, detectIntent, TEMPLATES } from '@poetry/core';
import Header from './components/Header';
import SmartComposer from './components/SmartComposer';
import ResultsPanel from './components/ResultsPanel';
import GenerationPanel from './components/GenerationPanel';
import PoetsBattlePage from './components/PoetsBattlePage';
import VisionPoemPage from './components/VisionPoemPage';
import DemoHub from './components/DemoHub/DemoHub';
import type { CheckResult, PoemForm } from '@poetry/core';

export default function App() {
  const [view, setView] = useState<'composer' | 'battle' | 'vision' | 'demohub'>('demohub');
  const [inputText, setInputText] = useState<string>(TEMPLATES[0].content);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [genRequest, setGenRequest] = useState<{ text: string; form: PoemForm } | null>(null);

  const [apiKey, setApiKey] = useState<string>(() => {
    return localStorage.getItem('gemini_api_key') || import.meta.env.VITE_GEMINI_API_KEY || '';
  });

  const intent = detectIntent(inputText);

  // Live 格律 check whenever the input looks like a complete poem.
  useEffect(() => {
    if (intent.kind === 'poem') {
      setCheckResult(checkPoem(inputText));
    } else {
      setCheckResult(null);
    }
  }, [inputText, intent.kind]);

  const handleTextChange = (text: string) => {
    setInputText(text);
    setGenRequest(null);
  };

  const handleApiKeyChange = (key: string) => {
    setApiKey(key);
    if (key.trim()) {
      localStorage.setItem('gemini_api_key', key);
    }
  };

  const handleGenerate = (form: PoemForm) => {
    setGenRequest({ text: inputText, form });
  };

  const handleApplyPoem = (poem: string) => {
    setInputText(poem);
    setGenRequest(null);
  };

  return (
    <div className="app-container">
      <Header />

      <div className="view-toggle-bar">
        <button
          className={`toggle-btn gold-highlight ${view === 'demohub' ? 'active' : ''}`}
          onClick={() => setView('demohub')}
        >
          ✨ 教学演示中心 (Demo 1–6)
        </button>
        <button
          className={`toggle-btn ${view === 'composer' ? 'active' : ''}`}
          onClick={() => setView('composer')}
        >
          格律写诗
        </button>
        <button
          className={`toggle-btn ${view === 'battle' ? 'active' : ''}`}
          onClick={() => setView('battle')}
        >
          诗人大比拼
        </button>
      </div>

      <main className="composer-flow">
        {view === 'demohub' ? (
          <DemoHub />
        ) : view === 'battle' ? (
          <PoetsBattlePage />
        ) : view === 'vision' ? (
          <VisionPoemPage />
        ) : (
          <>
            <SmartComposer
              inputText={inputText}
              intent={intent}
              apiKey={apiKey}
              templates={TEMPLATES}
              onTextChange={handleTextChange}
              onApiKeyChange={handleApiKeyChange}
              onGenerate={handleGenerate}
            />

            {genRequest && (
              <GenerationPanel
                key={`${genRequest.form}|${genRequest.text}`}
                sourceText={genRequest.text}
                form={genRequest.form}
                apiKey={apiKey}
                onApplyPoem={handleApplyPoem}
              />
            )}

            {!genRequest && intent.kind === 'poem' && checkResult && (
              <ResultsPanel result={checkResult} />
            )}
          </>
        )}
      </main>

      <footer>
        <p>
          声律华章 &copy; 2026. 基于传统《平水韵》与近体诗格律规则开发。
        </p>
      </footer>
    </div>
  );
}

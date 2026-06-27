import { useState, useEffect } from 'react';
import { checkPoem } from './utils/rhythmEngine';
import { detectProse, TEMPLATES } from './utils/poemParser';
import Header from './components/Header';
import EditorPanel from './components/EditorPanel';
import ResultsPanel from './components/ResultsPanel';
import type { CheckResult } from './types';

export default function App() {
  const [poetryText, setPoetryText] = useState<string>(TEMPLATES[0].content);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<number>(0);
  const [isProseDetected, setIsProseDetected] = useState<boolean>(false);

  const [geminiApiKey, setGeminiApiKey] = useState<string>(() => {
    return localStorage.getItem('gemini_api_key') || import.meta.env.VITE_GEMINI_API_KEY || '';
  });

  // Run checkPoem whenever text changes
  useEffect(() => {
    if (poetryText.trim()) {
      setResult(checkPoem(poetryText));
      setIsProseDetected(detectProse(poetryText));
    } else {
      setResult(null);
      setIsProseDetected(false);
    }
  }, [poetryText]);

  const handleTemplateClick = (index: number) => {
    setActiveTemplate(index);
    setPoetryText(TEMPLATES[index].content);
  };

  const handleTextChange = (text: string) => {
    setActiveTemplate(-1);
    setPoetryText(text);
  };

  const handleClear = () => {
    setActiveTemplate(-1);
    setPoetryText('');
  };

  const handleRecheck = () => {
    setResult(checkPoem(poetryText));
  };

  const handleQuickConvert = () => {
    setTimeout(() => {
      document.getElementById('ai-assistant-card')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleApplyPoem = (poem: string) => {
    setPoetryText(poem);
    setActiveTemplate(-1);
  };

  return (
    <div className="app-container">
      <Header />

      <main className="panel-grid">
        <EditorPanel
          poetryText={poetryText}
          activeTemplate={activeTemplate}
          isProseDetected={isProseDetected}
          templates={TEMPLATES}
          onTextChange={handleTextChange}
          onTemplateClick={handleTemplateClick}
          onClear={handleClear}
          onRecheck={handleRecheck}
          onQuickConvert={handleQuickConvert}
        />

        <ResultsPanel
          result={result}
          poetryText={poetryText}
          geminiApiKey={geminiApiKey}
          onApiKeyChange={setGeminiApiKey}
          onApplyPoem={handleApplyPoem}
        />
      </main>

      <footer>
        <p>
          声律华章 &copy; 2026. 基于传统《平水韵》与近体诗格律规则开发。
        </p>
      </footer>
    </div>
  );
}

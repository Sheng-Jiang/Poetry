import React from 'react';

const MarkdownRenderer: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split('\n');
  const renderedElements: React.ReactNode[] = [];

  let currentSection = '';
  let paragraphBuffer: string[] = [];

  const flushParagraph = (key: string) => {
    if (paragraphBuffer.length > 0) {
      const text = paragraphBuffer.join('\n');
      if (currentSection === '格律诗作' || currentSection === '格律诗词' || currentSection === '诗作') {
        renderedElements.push(
          <div key={key} className="ai-preview-poem" style={{ whiteSpace: 'pre-line' }}>
            {text}
          </div>
        );
      } else {
        renderedElements.push(
          <p key={key}>{text}</p>
        );
      }
      paragraphBuffer = [];
    }
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('###')) {
      flushParagraph(`p-${idx}`);
      const headerText = trimmed.replace(/^###\s*/, '');
      currentSection = headerText;
      renderedElements.push(<h3 key={`h-${idx}`}>{headerText}</h3>);
    } else if (trimmed) {
      paragraphBuffer.push(trimmed);
    } else {
      flushParagraph(`p-${idx}`);
    }
  });

  flushParagraph('p-final');

  return <div className="markdown-body">{renderedElements}</div>;
};

export default MarkdownRenderer;

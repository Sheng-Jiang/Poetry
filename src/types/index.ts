// Re-export from rhythmEngine
export type { CharDetails, LineDetails, CheckResult } from '../utils/rhythmEngine';

export interface Template {
  name: string;
  desc: string;
  content: string;
}

export type PoemForm = '5-jueju' | '7-jueju' | '5-lushi' | '7-lushi';

export const FORM_LABELS: Record<PoemForm, string> = {
  '5-jueju': '五言绝句 (共4句，每句5字)',
  '7-jueju': '七言绝句 (共4句，每句7字)',
  '5-lushi': '五言律诗 (共8句，每句5字，第3-4句、第5-6句对仗)',
  '7-lushi': '七言律诗 (共8句，每句7字，第3-4句、第5-6句对仗)'
};

// A classical line retrieved from the vector store for RAG grounding / 知音.
export interface PoemReference {
  text: string;
  title: string;
  author: string;
  dynasty: string;
  source: string;
  distance?: number;
}

// Agentic loop types
export interface AgenticIteration {
  round: number;
  poem: string;
  errors: string[];
  isValid: boolean;
}

export interface AgenticLoopResult {
  finalPoem: string;
  fullMarkdown: string;
  iterations: AgenticIteration[];
  totalRounds: number;
  isFullyValid: boolean;
  references: PoemReference[];
}

export interface AgenticLoopProgress {
  currentRound: number;
  maxRounds: number;
  status: 'retrieving' | 'generating' | 'verifying' | 'fixing' | 'done' | 'failed';
  message: string;
  iterations: AgenticIteration[];
  streamedMarkdown: string;
}

export interface FileExcerpt {
  /** Relative path from project root */
  path: string;
  /**
   * Line range as "45-89" or "all" for small files.
   * Junior MUST specify line ranges for files >100 lines.
   * The compressor will apply additional trimming if over budget.
   */
  lines: string;
  /** One sentence: why this file is relevant to the blocker */
  why: string;
  /** Raw file content (will be trimmed by compressor) */
  content: string;
}

export interface Attempt {
  /** What was attempted — 1 line, plain English */
  tried: string;
  /** The exact command or code snippet used, if applicable */
  cmd?: string;
  /**
   * The error message, unexpected output, or failure description.
   * Include the raw error — compressor will extract the relevant part.
   */
  result: string;
}

export interface Investigation {
  /**
   * Short human-readable label. Must match a canRun[] entry label
   * if this is deltaEvidence in round 2.
   */
  label: string;
  /** Exact command that was run */
  command: string;
  /**
   * Raw stdout/stderr output.
   * For large outputs, the compressor extracts the first error occurrence + context.
   */
  output: string;
  exitCode: number;
}

export interface AskExpertInput {
  goal: string;
  blocker: string;
  files?: FileExcerpt[];
  attempts?: Attempt[];
  evidence?: Investigation[];
  questions?: string[];
  canRun?: string[];
  sessionId?: string;
  deltaEvidence?: Investigation[];
}

export interface ExpertNeedsMore {
  needsMore: true;
  run: Array<{ label: string; command: string }>;
  reason: string;
}

export interface ExpertSolution {
  needsMore: false;
  solution: string;
  sessionId: string;
}

export type ExpertResponse = ExpertNeedsMore | ExpertSolution;

export interface Session {
  id: string;
  /** SHA-1 hash of goal + blocker + file paths + attempt results */
  contextHash: string;
  /** Full conversation history for multi-turn continuity */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** Current round number (0-indexed, incremented before each expert call) */
  round: number;
  /** True after expert provides a final solution or max rounds reached */
  resolved: boolean;
  createdAt: number;
}

export interface Config {
  api_key: string;
  base_url: string;
  model: string;
  max_expert_tokens_out: number;
  temperature: number;
  limits: {
    token_budget_in: number;
    max_file_chars: number;
    max_output_chars: number;
    max_files: number;
    max_attempts: number;
    max_investigations: number;
    max_questions: number;
  };
  session: {
    ttl_minutes: number;
    max_rounds: number;
    block_duplicate_context: boolean;
  };
}

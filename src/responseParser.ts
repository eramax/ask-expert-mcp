import type { ExpertNeedsMore, ExpertResponse, ExpertSolution } from './types.js';

function isNeedsMoreCandidate(value: unknown): value is ExpertNeedsMore {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<ExpertNeedsMore>;
  if (candidate.needsMore !== true || !Array.isArray(candidate.run) || typeof candidate.reason !== 'string') {
    return false;
  }

  return candidate.run.every(
    item =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as { label?: unknown }).label === 'string' &&
      typeof (item as { command?: unknown }).command === 'string'
  );
}

export function parseExpertResponse(rawResponse: string, sessionId: string): ExpertResponse {
  try {
    const candidate: unknown = JSON.parse(rawResponse);
    if (isNeedsMoreCandidate(candidate)) {
      return {
        needsMore: true,
        run: candidate.run,
        reason: candidate.reason,
      };
    }
  } catch {
    // Malformed JSON is treated as a plain-text solution.
  }

  const solution: ExpertSolution = {
    needsMore: false,
    solution: rawResponse,
    sessionId,
  };
  return solution;
}

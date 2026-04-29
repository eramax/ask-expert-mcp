import type { AskExpertInput, Config, FileExcerpt, Investigation } from './types.js';

const CHARS_PER_TOKEN = 3.8;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function compressStackTrace(raw: string, maxChars: number): string {
  const lines = raw.split('\n');
  const errIdx = lines.findIndex(line =>
    /error|exception|failed|cannot|undefined|null|panic/i.test(line)
  );

  if (errIdx === -1) {
    return raw.slice(0, maxChars);
  }

  const kept = [
    ...lines.slice(Math.max(0, errIdx - 1), errIdx + 1),
    ...lines.slice(errIdx + 1, errIdx + 5),
    lines.length > errIdx + 6 ? '  ...[truncated]' : '',
  ].filter(Boolean);

  return kept.join('\n').slice(0, maxChars);
}

export function extractFileLines(content: string, lines: string, maxChars: number): string {
  if (lines === 'all') {
    return content.slice(0, maxChars);
  }

  const match = /^(\d+)-(\d+)$/.exec(lines);
  if (!match) {
    return content.slice(0, maxChars);
  }

  const [, startRaw, endRaw] = match;
  const startLine = Number(startRaw);
  const endLine = Number(endRaw);
  if (!Number.isFinite(startLine) || !Number.isFinite(endLine) || startLine <= 0 || endLine < startLine) {
    return content.slice(0, maxChars);
  }

  const fileLines = content.split('\n');
  const start = Math.max(0, startLine - 10 - 1);
  const end = Math.min(fileLines.length, endLine + 10);
  const excerpt = `/* lines ${startLine}-${endLine} (±10) */\n${fileLines.slice(start, end).join('\n')}`;
  return excerpt.slice(0, maxChars);
}

function compressInvestigation(inv: Investigation, maxChars: number): Investigation {
  return {
    ...inv,
    output: compressStackTrace(inv.output, maxChars),
  };
}

function compressFile(file: FileExcerpt, maxChars: number): FileExcerpt {
  return {
    ...file,
    content: extractFileLines(file.content, file.lines, maxChars),
  };
}

export function compressBrief(input: AskExpertInput, cfg: Config['limits']): AskExpertInput {
  let fileChars = cfg.max_file_chars;
  let outputChars = cfg.max_output_chars;
  let files = (input.files ?? []).map(file => compressFile(file, fileChars));
  let evidence = (input.evidence ?? []).map(inv => compressInvestigation(inv, outputChars));

  for (let pass = 0; pass < 4; pass++) {
    const built: AskExpertInput = { ...input, files, evidence };
    if (estimateTokens(JSON.stringify(built)) <= cfg.token_budget_in || pass === 3) {
      return built;
    }

    if (pass === 0) {
      outputChars = Math.max(1, Math.floor(outputChars * 0.5));
      evidence = (input.evidence ?? []).map(inv => compressInvestigation(inv, outputChars));
      continue;
    }

    if (pass === 1) {
      fileChars = Math.max(1, Math.floor(fileChars * 0.5));
      files = (input.files ?? []).map(file => compressFile(file, fileChars));
      continue;
    }

    if (pass === 2) {
      files = files.slice(0, -1);
      continue;
    }
  }

  return { ...input, files, evidence };
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { compressBrief, compressStackTrace, extractFileLines } from '../src/compressor.js';

describe('compressor', () => {
  it('extracts stack-trace context around the first error line', () => {
    const raw = [
      'line 1',
      'line 2',
      'TypeError: boom',
      '    at first',
      '    at second',
      '    at third',
      '    at fourth',
      '    at fifth',
      'line 9',
    ].join('\n');

    const result = compressStackTrace(raw, 500);

    assert.equal(
      result,
      [
        'line 2',
        'TypeError: boom',
        '    at first',
        '    at second',
        '    at third',
        '    at fourth',
        '  ...[truncated]',
      ].join('\n')
    );
  });

  it('extracts padded file lines for a line range', () => {
    const content = Array.from({ length: 120 }, (_, i) => `line ${i + 1}`).join('\n');

    const result = extractFileLines(content, '45-89', 5000);

    assert.match(result, /^\/\* lines 45-89 \(±10\) \*\//);
    assert.match(result, /line 35/);
    assert.match(result, /line 99/);
  });

  it('compresses a large brief toward the configured token budget', () => {
    const input = {
      goal: 'Fix a hard bug',
      blocker: 'Build fails',
      files: [
        {
          path: 'src/a.ts',
          lines: '1-120',
          why: 'core logic',
          content: Array.from({ length: 200 }, (_, i) => `file line ${i + 1}`).join('\n'),
        },
        {
          path: 'src/b.ts',
          lines: 'all',
          why: 'supporting logic',
          content: 'x'.repeat(5000),
        },
      ],
      attempts: [{ tried: 'ran build', cmd: 'npm run build', result: 'failed'.repeat(200) }],
      evidence: [
        {
          label: 'build output',
          command: 'npm run build',
          output: ['header', 'ReferenceError: crash', '    at one', '    at two', '    at three', '    at four', '    at five'].join('\n'),
          exitCode: 1,
        },
      ],
      questions: ['What is the root cause?'],
      canRun: ['tsconfig dump: `npx tsc --showConfig`'],
    };

    const result = compressBrief(input as never, {
      token_budget_in: 300,
      max_file_chars: 120,
      max_output_chars: 80,
      max_files: 4,
      max_attempts: 3,
      max_investigations: 3,
      max_questions: 3,
    });

    assert.equal(result.files?.length, 1);
    assert.ok((result.evidence?.[0]?.output.length ?? 0) < input.evidence[0].output.length);
  });
});

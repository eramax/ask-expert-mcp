import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildUserPrompt, SYSTEM_PROMPT } from '../src/briefBuilder.js';

describe('briefBuilder', () => {
  it('builds the round 1 prompt with evidence, questions, and canRun entries', () => {
    const prompt = buildUserPrompt(
      {
        goal: 'Build the server',
        blocker: 'The import path fails',
        files: [
          { path: 'src/index.ts', lines: '1-20', why: 'entry point', content: 'content' },
        ],
        attempts: [
          { tried: 'changed import', cmd: 'npm run build', result: 'same error' },
        ],
        evidence: [
          { label: 'build output', command: 'npm run build', output: 'boom', exitCode: 1 },
        ],
        questions: ['Should we use NodeNext?'],
        canRun: ['node version: `node --version`'],
      },
      false
    );

    assert.match(SYSTEM_PROMPT, /junior agent prepared this brief/i);
    assert.match(prompt, /GOAL: Build the server/);
    assert.match(prompt, /BLOCKER: The import path fails/);
    assert.match(prompt, /— FILES —/);
    assert.match(prompt, /— WHAT WAS TRIED —/);
    assert.match(prompt, /— EVIDENCE —/);
    assert.match(prompt, /— QUESTIONS —/);
    assert.match(prompt, /— AGENT CAN RUN ON REQUEST —/);
  });

  it('builds the round 2 prompt from delta evidence only', () => {
    const prompt = buildUserPrompt(
      {
        goal: 'ignored',
        blocker: 'ignored',
        deltaEvidence: [
          { label: 'new log', command: 'tail -n 20', output: 'stack', exitCode: 0 },
        ],
      },
      true
    );

    assert.match(prompt, /FOLLOW-UP \(round 2\): Data you requested:/);
    assert.match(prompt, /\[new log\] exit:0/);
    assert.doesNotMatch(prompt, /— FILES —/);
  });
});

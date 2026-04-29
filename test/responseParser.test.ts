import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseExpertResponse } from '../src/responseParser.js';

describe('responseParser', () => {
  it('parses structured needsMore JSON', () => {
    const result = parseExpertResponse(
      '{"needsMore":true,"run":[{"label":"build","command":"npm run build"}],"reason":"need build output"}',
      'session-1'
    );

    assert.deepEqual(result, {
      needsMore: true,
      run: [{ label: 'build', command: 'npm run build' }],
      reason: 'need build output',
    });
  });

  it('falls back to a solution when JSON is malformed', () => {
    const result = parseExpertResponse('{"needsMore":true', 'session-1');

    assert.equal(result.needsMore, false);
    assert.equal(result.sessionId, 'session-1');
    assert.equal(result.solution, '{"needsMore":true');
  });
});

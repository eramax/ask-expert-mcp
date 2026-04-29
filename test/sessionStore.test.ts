import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  getOrCreateSession,
  getSession,
  incrementRound,
  markResolved,
  pushHistory,
  __resetSessionStoreForTests,
} from '../src/sessionStore.js';

describe('sessionStore', () => {
  it('creates sessions and detects duplicate active context', () => {
    __resetSessionStoreForTests();

    const first = getOrCreateSession(undefined, 'goal', 'blocker', ['b.ts', 'a.ts'], ['result'], 10_000);
    const second = getOrCreateSession(undefined, 'goal', 'blocker', ['a.ts', 'b.ts'], ['result'], 10_000);

    assert.equal(first.isNew, true);
    assert.equal(first.isDuplicate, false);
    assert.equal(second.session.id, first.session.id);
    assert.equal(second.isDuplicate, true);
  });

  it('tracks round state and resolution', () => {
    __resetSessionStoreForTests();

    const { session } = getOrCreateSession(undefined, 'goal', 'blocker', [], [], 10_000);
    incrementRound(session.id);
    pushHistory(session.id, 'user', 'hello');
    markResolved(session.id);

    const loaded = getSession(session.id);
    assert.equal(loaded?.round, 1);
    assert.equal(loaded?.resolved, true);
    assert.deepEqual(loaded?.history, [{ role: 'user', content: 'hello' }]);
  });
});

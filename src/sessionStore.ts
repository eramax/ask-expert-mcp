import crypto from 'node:crypto';

import type { Session } from './types.js';

const store = new Map<string, Session>();

function makeHash(goal: string, blocker: string, paths: string[], results: string[]): string {
  const key = [goal, blocker, ...paths.sort(), ...results].join('||');
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

function pruneExpiredSessions(ttlMs: number): void {
  const now = Date.now();
  for (const [id, session] of store) {
    if (now - session.createdAt > ttlMs) {
      store.delete(id);
    }
  }
}

export function getOrCreateSession(
  sessionId: string | undefined,
  goal: string,
  blocker: string,
  filePaths: string[],
  attemptResults: string[],
  ttlMs: number
): { session: Session; isNew: boolean; isDuplicate: boolean } {
  pruneExpiredSessions(ttlMs);
  const hash = makeHash(goal, blocker, filePaths, attemptResults);

  if (sessionId && store.has(sessionId)) {
    const session = store.get(sessionId)!;
    return { session, isNew: false, isDuplicate: session.contextHash === hash };
  }

  for (const session of store.values()) {
    if (!session.resolved && session.contextHash === hash) {
      return { session, isNew: false, isDuplicate: true };
    }
  }

  const id = crypto.randomUUID();
  const session: Session = {
    id,
    contextHash: hash,
    history: [],
    round: 0,
    resolved: false,
    createdAt: Date.now(),
  };

  store.set(id, session);
  return { session, isNew: true, isDuplicate: false };
}

export function pushHistory(id: string, role: 'user' | 'assistant', content: string): void {
  store.get(id)?.history.push({ role, content });
}

export function incrementRound(id: string): void {
  const session = store.get(id);
  if (session) {
    session.round++;
  }
}

export function markResolved(id: string): void {
  const session = store.get(id);
  if (session) {
    session.resolved = true;
  }
}

export function getSession(id: string): Session | undefined {
  return store.get(id);
}

export function __resetSessionStoreForTests(): void {
  store.clear();
}

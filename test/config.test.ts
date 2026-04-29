import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { loadConfig, resolveConfigPath } from '../src/config.js';

describe('config', () => {
  it('prefers ASK_EXPERT_CONFIG when set', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ask-expert-config-'));
    const configPath = join(dir, 'ask-expert.config.json');
    writeFileSync(
      configPath,
      JSON.stringify({
        api_key: 'k',
        base_url: 'https://openrouter.ai/api/v1',
        model: 'test-model',
        max_expert_tokens_out: 1,
        temperature: 0.1,
        limits: {
          token_budget_in: 1,
          max_file_chars: 1,
          max_output_chars: 1,
          max_files: 1,
          max_attempts: 1,
          max_investigations: 1,
          max_questions: 1,
        },
        session: {
          ttl_minutes: 1,
          max_rounds: 2,
          block_duplicate_context: true,
        },
      })
    );

    const previous = process.env.ASK_EXPERT_CONFIG;
    process.env.ASK_EXPERT_CONFIG = configPath;
    try {
      assert.equal(resolveConfigPath(), configPath);
      assert.equal(loadConfig(configPath).model, 'test-model');
    } finally {
      if (previous === undefined) {
        delete process.env.ASK_EXPERT_CONFIG;
      } else {
        process.env.ASK_EXPERT_CONFIG = previous;
      }
    }
  });
});

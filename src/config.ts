import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import type { Config } from './types.js';

const configSchema = z.object({
  api_key: z.string().min(1),
  base_url: z.string().url().or(z.string().startsWith('http://')).or(z.string().startsWith('https://')),
  model: z.string().min(1),
  max_expert_tokens_out: z.number().int().positive(),
  temperature: z.number().min(0).max(2),
  limits: z.object({
    token_budget_in: z.number().int().positive(),
    max_file_chars: z.number().int().positive(),
    max_output_chars: z.number().int().positive(),
    max_files: z.number().int().positive(),
    max_attempts: z.number().int().positive(),
    max_investigations: z.number().int().positive(),
    max_questions: z.number().int().positive(),
  }),
  session: z.object({
    ttl_minutes: z.number().int().positive(),
    max_rounds: z.number().int().positive().max(3),
    block_duplicate_context: z.boolean(),
  }),
});

export function loadConfig(configPath = resolve(process.cwd(), 'ask-expert.config.json')): Config {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch (error) {
    throw new Error(`Missing configuration file at ${configPath}`);
  }

  const parsed = JSON.parse(raw) as unknown;
  const result = configSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Invalid configuration in ${configPath}: ${result.error.message}`);
  }

  return result.data satisfies Config;
}

export { configSchema };

export function resolveConfigPath(): string {
  const envPath = process.env.ASK_EXPERT_CONFIG?.trim();
  if (envPath) {
    return resolve(envPath);
  }

  const candidates = [
    resolve(process.cwd(), 'ask-expert.config.json'),
    resolve(fileURLToPath(new URL('.', import.meta.url)), '..', 'ask-expert.config.json'),
    resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'ask-expert.config.json'),
  ];

  for (const candidate of candidates) {
    try {
      readFileSync(candidate, 'utf-8');
      return candidate;
    } catch {
      // keep searching
    }
  }

  return candidates[0];
}

import OpenAI from 'openai';

import type { Config } from './types.js';

let client: OpenAI | null = null;

function getClient(cfg: Config): OpenAI {
  if (!client) {
    client = new OpenAI({
      apiKey: cfg.api_key,
      baseURL: cfg.base_url,
    });
  }

  return client;
}

export async function callExpert(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  cfg: Config
): Promise<string> {
  const expert = getClient(cfg);
  const response = await expert.chat.completions.create({
    model: cfg.model,
    messages,
    max_tokens: cfg.max_expert_tokens_out,
    temperature: cfg.temperature,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error('Expert returned empty response');
  }

  if (typeof content === 'string') {
    return content;
  }

  return String(content);
}

export function __resetExpertClientForTests(): void {
  client = null;
}

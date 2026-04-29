#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { buildUserPrompt, SYSTEM_PROMPT } from './briefBuilder.js';
import { compressBrief } from './compressor.js';
import { loadConfig, resolveConfigPath } from './config.js';
import { callExpert } from './expertClient.js';
import {
  getOrCreateSession,
  incrementRound,
  markResolved,
  pushHistory,
} from './sessionStore.js';
import { parseExpertResponse } from './responseParser.js';
import type { AskExpertInput, Config } from './types.js';

const schemaLimits = {
  maxFiles: 20,
  maxAttempts: 20,
  maxInvestigations: 20,
  maxQuestions: 20,
} as const;

const server = new McpServer({ name: 'ask-expert-mcp', version: '1.0.0' });

const FileSchema = z.object({
  path: z.string(),
  lines: z.string().default('all'),
  why: z.string().max(120),
  content: z.string(),
});

const AttemptSchema = z.object({
  tried: z.string().max(200),
  cmd: z.string().optional(),
  result: z.string().max(800),
});

const InvestigationSchema = z.object({
  label: z.string().max(60),
  command: z.string(),
  output: z.string(),
  exitCode: z.number().default(0),
});

let cachedConfig: Config | null = null;

function getConfig(): { config: Config | null; error: string | null } {
  if (cachedConfig) {
    return { config: cachedConfig, error: null };
  }

  try {
    cachedConfig = loadConfig(resolveConfigPath());
    return { config: cachedConfig, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { config: null, error: message };
  }
}

server.tool(
  'askExpert',
  {
    goal: z.string().max(300).describe('Main objective - 1-2 sentences'),
    blocker: z.string().max(300).describe('The specific blocker - 1-2 sentences'),
    files: z.array(FileSchema).max(schemaLimits.maxFiles).default([]),
    attempts: z.array(AttemptSchema).max(schemaLimits.maxAttempts).default([]),
    evidence: z.array(InvestigationSchema).max(schemaLimits.maxInvestigations).default([]),
    questions: z.array(z.string().max(200)).max(schemaLimits.maxQuestions).default([]),
    canRun: z.array(z.string().max(200)).max(5).default([]),
    sessionId: z.string().default(''),
    deltaEvidence: z.array(InvestigationSchema).default([]),
  },
  async (args) => {
    const input = args as AskExpertInput;
    const runtime = getConfig();
    if (!runtime.config) {
      return {
        content: [
          {
            type: 'text',
            text: `[askExpert] Server configuration could not be loaded: ${runtime.error}\n` +
              `Set ASK_EXPERT_CONFIG or create ask-expert.config.json, then retry.`,
          },
        ],
      };
    }

    const cfg = runtime.config;
    const TTL_MS = cfg.session.ttl_minutes * 60 * 1000;
    const isFollowUp = !!input.sessionId && (input.deltaEvidence?.length ?? 0) > 0;

    const { session, isDuplicate } = getOrCreateSession(
      input.sessionId || undefined,
      input.goal,
      input.blocker,
      input.files?.map(file => file.path) ?? [],
      input.attempts?.map(attempt => attempt.result) ?? [],
      TTL_MS
    );

    if (isDuplicate && cfg.session.block_duplicate_context) {
      return {
        content: [
          {
            type: 'text',
            text:
              `[askExpert] BLOCKED - identical context already sent (session: ${session.id}).\n` +
              `Either implement the previous expert solution, or call again with sessionId="${session.id}" and genuinely new deltaEvidence[].`,
          },
        ],
      };
    }

    if (session.resolved) {
      return {
        content: [
          {
            type: 'text',
            text:
              `[askExpert] Session ${session.id} is already resolved. Implement the solution, then start a new session for a new problem.`,
          },
        ],
      };
    }

    if (session.round >= cfg.session.max_rounds) {
      markResolved(session.id);
      return {
        content: [
          {
            type: 'text',
            text:
              `[askExpert] Max rounds (${cfg.session.max_rounds}) reached for session ${session.id}. ` +
              `Implement the last expert response. Do not call askExpert again for this problem.`,
          },
        ],
      };
    }

    const compressed = isFollowUp ? input : compressBrief(input, cfg.limits);
    const userPrompt = buildUserPrompt(compressed, isFollowUp);
    const messages = [
      { role: 'system' as const, content: SYSTEM_PROMPT },
      ...session.history,
      { role: 'user' as const, content: userPrompt },
    ];

    incrementRound(session.id);
    pushHistory(session.id, 'user', userPrompt);

    let rawResponse: string;
    try {
      rawResponse = await callExpert(messages, cfg);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [
          {
            type: 'text',
            text: `[askExpert] API error: ${message}\nSession ${session.id} preserved. Retry or check your config.`,
          },
        ],
      };
    }

    pushHistory(session.id, 'assistant', rawResponse);
    const parsed = parseExpertResponse(rawResponse, session.id);

    if (!parsed.needsMore) {
      markResolved(session.id);
      return {
        content: [
          {
            type: 'text',
            text: `[session:${session.id} round:${session.round}]\n\n${parsed.solution}`,
          },
        ],
      };
    }

    const runList = parsed.run.map(run => `  • ${run.label}: \`${run.command}\``).join('\n');

    return {
      content: [
        {
          type: 'text',
          text:
            `[session:${session.id} round:${session.round}] Expert needs one more thing (round ${session.round + 1} will be final):\n` +
            `Reason: ${parsed.reason}\n\n` +
            `Run the following, then call askExpert with:\n` +
            `  sessionId: "${session.id}"\n` +
            `  deltaEvidence: [ ...results from below ]\n\n` +
            `Commands:\n${runList}`,
        },
      ],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);

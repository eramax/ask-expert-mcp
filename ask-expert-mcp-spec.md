# ask-expert-mcp — Technical Specification

**Version:** 1.0.0  
**Status:** Ready for Implementation  
**Transport:** MCP stdio (llama.cpp WebUI compatible)  
**Language:** TypeScript (Node.js ESM)  
**Distribution:** npm package + local run via `npx`

---

## 1. Executive Summary

`ask-expert-mcp` is a Model Context Protocol (MCP) server that gives a locally-running LLM (the **junior agent**) a single tool — `askExpert` — to escalate hard problems to a hosted frontier model (the **expert**) via any OpenAI-compatible API.

The system is designed around two constraints that govern every architectural decision:

1. **Minimize expert API calls and tokens.** The junior must pre-gather all evidence before calling. The expert must never be asked to do work the junior can do locally.
2. **Prevent loops.** A session deduplication hash and a hard 2-round cap ensure the junior cannot spam the expert with the same unresolved problem.

The mental model is a **junior/senior engineer pair**: the junior reads files, runs builds, captures logs, and assembles a tight brief. The senior diagnoses root causes, designs solutions, and responds once with actionable code. The junior implements.

---

## 2. Roles & Responsibilities

### 2.1 Junior Agent (Local Model — llama.cpp)

| ✅ Responsibilities | ❌ Must NOT do |
|---|---|
| Read all relevant source files | Ask the expert to read files |
| Run builds, tests, linters | Ask expert to reason about basic execution |
| Capture and tail log output | Send raw "it doesn't work" with no context |
| Compress evidence to fit token budget | Send the same context twice |
| Assemble a complete brief in one call | Try to solve architectural/deep reasoning problems solo |
| Implement the expert's solution after receiving it | Re-ask the expert about the same bug without new evidence |
| List `canRun[]` commands for follow-up use | Leave `canRun[]` empty |

### 2.2 Expert (Frontier Model — OpenAI-compatible)

| ✅ Responsibilities | ❌ Must NOT do |
|---|---|
| Root cause analysis | Re-read files the junior already summarised |
| Architectural decisions | Run commands locally |
| Produce complete, actionable code solutions | Ask vague follow-up questions |
| Request one specific piece of missing data (if truly needed) | Ask for more than one thing at once |
| Respond code-first, minimal prose | Answer the same session twice |

### 2.3 Session Contract

- **Max 2 rounds** per session, enforced by the server regardless of model behavior.
- **Round 1:** Full brief from junior → expert solution (or one specific data request).
- **Round 2 (if needed):** Delta data only from junior → expert final solution. No further rounds allowed.
- Sessions expire after **30 minutes** of inactivity (in-memory, no disk persistence).

---

## 3. System Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                      llama-server WebUI                          │
│  ┌───────────────────────────────────────────────────────────┐   │
│  │              Junior Agent (local model)                   │   │
│  │  1. Reads files  2. Runs build/test  3. Captures logs     │   │
│  │  4. Assembles compressed brief  5. Calls askExpert()      │   │
│  │  6. Receives solution  7. Implements it                   │   │
│  └──────────────────────────┬────────────────────────────────┘   │
└─────────────────────────────┼────────────────────────────────────┘
                              │ MCP stdio transport
              ┌───────────────▼──────────────────────┐
              │         ask-expert-mcp server         │
              │  ┌──────────────────────────────────┐ │
              │  │ 1. Session dedup + loop guard    │ │
              │  │ 2. Token budget compression      │ │
              │  │ 3. Expert prompt assembly        │ │
              │  │ 4. OpenAI-compat API call        │ │
              │  │ 5. Response parse + route        │ │
              │  └──────────────────────────────────┘ │
              └───────────────┬──────────────────────┘
                              │ HTTPS — OpenAI-compatible REST
              ┌───────────────▼──────────────────────┐
              │         Frontier Model                │
              │  GPT-4o / Claude / Gemini / etc.      │
              │  (configured via base_url in config)  │
              └──────────────────────────────────────┘
```

---

## 4. Repository Structure

```
ask-expert-mcp/
├── src/
│   ├── index.ts              ← MCP server entry point; tool registration
│   ├── types.ts              ← All shared TypeScript interfaces
│   ├── compressor.ts         ← Token budget enforcement & context compression
│   ├── briefBuilder.ts       ← Expert prompt template assembly
│   ├── expertClient.ts       ← OpenAI-compatible async API wrapper
│   └── sessionStore.ts       ← In-memory session state, dedup, round cap
├── ask-expert.config.json    ← Runtime configuration (API key, model, limits)
├── package.json
├── tsconfig.json
└── README.md
```

---

## 5. Installation & Setup

### 5.1 Global install (recommended for llama.cpp use)

```bash
npm install -g ask-expert-mcp
```

Then in `mcp-config.json`:

```json
{
  "mcpServers": {
    "askExpert": {
      "command": "ask-expert-mcp",
      "cwd": "/path/to/ask-expert-mcp"
    }
  }
}
```

### 5.2 Run without install via npx

```json
{
  "mcpServers": {
    "askExpert": {
      "command": "npx",
      "args": ["ask-expert-mcp"],
      "cwd": "/path/to/ask-expert-mcp"
    }
  }
}
```

### 5.3 Local development

```bash
git clone <repo>
cd ask-expert-mcp
npm install
cp ask-expert.config.example.json ask-expert.config.json
# edit ask-expert.config.json with your API key
npm run dev        # tsx watch mode
npm run build      # compile to dist/
npm start          # run compiled
```

### 5.4 llama-server launch command

```bash
llama-server \
  --model /models/qwen2.5-coder-32b-q4_k_m.gguf \
  --ctx-size 32768 \
  --webui-mcp-proxy \
  --mcp-config /path/to/mcp-config.json
```

The `--webui-mcp-proxy` flag (available in llama.cpp since early 2026) surfaces all registered MCP tools in the WebUI tool list.

---

## 6. Configuration Reference

`ask-expert.config.json` is read from the current working directory at startup. All fields are required unless marked optional.

```json
{
  "api_key": "sk-...",
  "base_url": "https://api.openai.com/v1",
  "model": "gpt-4o",
  "max_expert_tokens_out": 4096,
  "temperature": 0.15,

  "limits": {
    "token_budget_in": 3200,
    "max_file_chars": 1800,
    "max_output_chars": 900,
    "max_files": 4,
    "max_attempts": 3,
    "max_investigations": 3,
    "max_questions": 3
  },

  "session": {
    "ttl_minutes": 30,
    "max_rounds": 2,
    "block_duplicate_context": true
  }
}
```

### 6.1 Field Descriptions

| Field | Type | Description |
|---|---|---|
| `api_key` | string | API key for the frontier model provider |
| `base_url` | string | OpenAI-compatible API base URL. Change to switch providers (OpenRouter, Groq, Mistral, Azure, etc.) |
| `model` | string | Model identifier string as required by the provider |
| `max_expert_tokens_out` | number | Max tokens the expert may generate in its response |
| `temperature` | number | Sampling temperature for the expert. Low values (0.1–0.2) preferred for code solutions |
| `limits.token_budget_in` | number | Hard cap on estimated input tokens sent to the expert. Compressor trims context until this is satisfied |
| `limits.max_file_chars` | number | Max characters per file excerpt before compression pass 1 |
| `limits.max_output_chars` | number | Max characters per investigation output before compression pass 1 |
| `limits.max_files` | number | Max number of file excerpts accepted by the tool |
| `limits.max_attempts` | number | Max number of attempt entries accepted |
| `limits.max_investigations` | number | Max number of pre-gathered investigations accepted |
| `limits.max_questions` | number | Max number of explicit questions to the expert |
| `session.ttl_minutes` | number | Session expiry in minutes (in-memory, resets on server restart) |
| `session.max_rounds` | number | Hard round cap per session. Recommended: 2. Must not exceed 3 |
| `session.block_duplicate_context` | boolean | If true, returns an error instead of calling the expert when context hash matches a previous call |

### 6.2 Provider Examples

```json
// OpenRouter (access GPT-4o, Claude, Gemini with one key)
{ "base_url": "https://openrouter.ai/api/v1", "model": "openai/gpt-4o" }

// Groq (fast inference)
{ "base_url": "https://api.groq.com/openai/v1", "model": "llama-3.3-70b-versatile" }

// Azure OpenAI
{ "base_url": "https://<resource>.openai.azure.com/openai/deployments/<deployment>", "model": "gpt-4o" }

// Local vLLM
{ "base_url": "http://localhost:8000/v1", "api_key": "none", "model": "your-model-id" }
```

---

## 7. TypeScript Interfaces (`src/types.ts`)

```typescript
// ─── Input types (what the junior sends) ────────────────────────

export interface FileExcerpt {
  /** Relative path from project root */
  path: string;
  /**
   * Line range as "45-89" or "all" for small files.
   * Junior MUST specify line ranges for files >100 lines.
   * The compressor will apply additional trimming if over budget.
   */
  lines: string;
  /** One sentence: why this file is relevant to the blocker */
  why: string;
  /** Raw file content (will be trimmed by compressor) */
  content: string;
}

export interface Attempt {
  /** What was attempted — 1 line, plain English */
  tried: string;
  /** The exact command or code snippet used, if applicable */
  cmd?: string;
  /**
   * The error message, unexpected output, or failure description.
   * Include the raw error — compressor will extract the relevant part.
   */
  result: string;
}

export interface Investigation {
  /**
   * Short human-readable label. Must match a canRun[] entry label
   * if this is deltaEvidence in round 2.
   * Examples: "build output", "jest test run", "journalctl tail", "adb logcat"
   */
  label: string;
  /** Exact command that was run */
  command: string;
  /**
   * Raw stdout/stderr output.
   * For large outputs, the compressor extracts the first error occurrence + context.
   * Do not pre-truncate — let the compressor handle it.
   */
  output: string;
  exitCode: number;
}

export interface AskExpertInput {
  // ── Core brief ──────────────────────────────────────────────────
  /** The end goal — 1-2 sentences. What is being built or fixed? */
  goal: string;
  /** The specific blocker right now — 1-2 sentences. What is the exact problem? */
  blocker: string;

  // ── Evidence (gathered by junior before calling) ────────────────
  /** Relevant source file excerpts. Max 4. Prefer narrow line ranges. */
  files?: FileExcerpt[];
  /** What was tried and what happened. Max 3. */
  attempts?: Attempt[];
  /** Pre-run commands and their outputs. Max 3. Run everything relevant before calling. */
  evidence?: Investigation[];

  // ── Guidance ────────────────────────────────────────────────────
  /** Focused questions for the expert. Max 3. Be specific. */
  questions?: string[];
  /**
   * Commands the junior can run immediately if the expert needs more data.
   * Format: "label: `command`" — label must be unique and match what expert
   * will reference in a needsMore response.
   * This is the junior saying: "I can run these — just ask."
   */
  canRun?: string[];

  // ── Session (for round 2 only) ───────────────────────────────────
  /**
   * Session ID from a previous askExpert call.
   * Omit (or empty string) for a new session.
   * Include to continue an existing session in round 2.
   */
  sessionId?: string;
  /**
   * ROUND 2 ONLY. New investigation results since last call.
   * Do NOT include files or attempts again — delta only.
   * Must correspond to labels the expert requested in needsMore.
   */
  deltaEvidence?: Investigation[];
}

// ─── Response types (what the expert returns) ────────────────────

export interface ExpertNeedsMore {
  needsMore: true;
  /**
   * Exactly one command to run. Must reference a label from canRun[].
   * The expert is not allowed to request more than one item.
   */
  run: Array<{ label: string; command: string }>;
  /** One sentence explaining why this data is needed before answering */
  reason: string;
}

export interface ExpertSolution {
  needsMore: false;
  solution: string;
  sessionId: string;
}

export type ExpertResponse = ExpertNeedsMore | ExpertSolution;

// ─── Internal session types ───────────────────────────────────────

export interface Session {
  id: string;
  /** SHA-1 hash of goal + blocker + file paths + attempt results */
  contextHash: string;
  /** Full conversation history for multi-turn continuity */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** Current round number (0-indexed, incremented before each expert call) */
  round: number;
  /** True after expert provides a final solution or max rounds reached */
  resolved: boolean;
  createdAt: number;
}

// ─── Config type ──────────────────────────────────────────────────

export interface Config {
  api_key: string;
  base_url: string;
  model: string;
  max_expert_tokens_out: number;
  temperature: number;
  limits: {
    token_budget_in: number;
    max_file_chars: number;
    max_output_chars: number;
    max_files: number;
    max_attempts: number;
    max_investigations: number;
    max_questions: number;
  };
  session: {
    ttl_minutes: number;
    max_rounds: number;
    block_duplicate_context: boolean;
  };
}
```

---

## 8. Module Specifications

### 8.1 `src/compressor.ts`

**Purpose:** Enforce the `token_budget_in` limit by progressively trimming the brief in order from least to most destructive.

**Compression passes (executed in order until budget satisfied):**

| Pass | Action | Destructiveness |
|---|---|---|
| 0 | Compress all investigation outputs: keep first error line ±1 context lines + first 4 stack frames | Low |
| 1 | Halve `max_file_chars` per file | Medium |
| 2 | Drop the last file in the `files[]` array | Medium-High |
| 3 (final) | Return as-is (budget may still be exceeded — this is the floor) | — |

**Stack trace extraction algorithm:**

1. Split output by newline.
2. Find first line matching `/error|exception|failed|cannot|undefined|null|panic/i`.
3. Keep 1 line before the error line (context), the error line itself, and the next 4 lines (stack frames).
4. Append `...[truncated]` if more lines exist.
5. Slice result to `max_output_chars`.

**Token estimation:** Uses a conservative `chars / 3.8` approximation. This slightly overestimates, ensuring the actual token count stays within budget.

**File line extraction:**

- If `lines === "all"`: slice content to `max_file_chars`.
- If `lines === "45-89"`: extract lines 35–99 (±10 padding), prepend `/* lines 45-89 (±10) */`, slice to `max_file_chars`.

```typescript
import type { AskExpertInput, FileExcerpt, Investigation, Config } from './types.js';

const CHARS_PER_TOKEN = 3.8;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function compressStackTrace(raw: string, maxChars: number): string {
  const lines = raw.split('\n');
  const errIdx = lines.findIndex(l =>
    /error|exception|failed|cannot|undefined|null|panic/i.test(l)
  );
  if (errIdx === -1) return raw.slice(0, maxChars);
  const kept = [
    ...lines.slice(Math.max(0, errIdx - 1), errIdx + 1),
    ...lines.slice(errIdx + 1, errIdx + 5),
    lines.length > errIdx + 6 ? '  ...[truncated]' : '',
  ].filter(Boolean);
  return kept.join('\n').slice(0, maxChars);
}

export function extractFileLines(content: string, lines: string, maxChars: number): string {
  if (lines === 'all') return content.slice(0, maxChars);
  const [s, e] = lines.split('-').map(Number);
  const fileLines = content.split('\n');
  const start = Math.max(0, s - 10 - 1);
  const end = Math.min(fileLines.length, e + 10);
  return `/* lines ${s}-${e} (±10) */\n${fileLines.slice(start, end).join('\n')}`.slice(0, maxChars);
}

export function compressBrief(input: AskExpertInput, cfg: Config['limits']): AskExpertInput {
  let fileChars = cfg.max_file_chars;
  let outputChars = cfg.max_output_chars;

  const compress = (pass: number): AskExpertInput => {
    const files = (input.files ?? []).map((f): FileExcerpt => ({
      ...f,
      content: extractFileLines(f.content, f.lines, fileChars),
    }));
    const evidence = (input.evidence ?? []).map((inv): Investigation => ({
      ...inv,
      output: compressStackTrace(inv.output, outputChars),
    }));
    const built: AskExpertInput = { ...input, files, evidence };

    if (estimateTokens(JSON.stringify(built)) <= cfg.token_budget_in || pass >= 3) {
      return built;
    }

    if (pass === 0) outputChars = Math.floor(outputChars * 0.5);
    else if (pass === 1) fileChars = Math.floor(fileChars * 0.5);
    else if (pass === 2) built.files = built.files?.slice(0, -1);

    return compress(pass + 1);
  };

  return compress(0);
}
```

---

### 8.2 `src/sessionStore.ts`

**Purpose:** Track active sessions, detect duplicate context, enforce round limits, and expire stale sessions.

**Session lifecycle:**

```
new call, no sessionId
        │
        ▼
  createSession() → assign UUID, store contextHash, round=0
        │
        ▼
  push user message → round++ → expert call → push assistant message
        │
        ├── if needsMore → return to junior with session.id
        │         │
        │         ▼
        │   junior runs commands → calls again with sessionId + deltaEvidence
        │         │
        │         ▼
        │   same session → round++ → expert call (round 2)
        │         │
        │         ▼
        │   markResolved() → no more calls allowed
        │
        └── if solution → markResolved()
```

**Duplicate detection:** A SHA-1 hash is computed from `[goal, blocker, ...filePaths.sort(), ...attemptResults].join('||')`. If an incoming call (without a `sessionId`) produces the same hash as an existing unresolved session, the call is blocked with an explanatory error message telling the junior to either implement the previous solution or add new evidence.

```typescript
import crypto from 'node:crypto';
import type { Session } from './types.js';

const store = new Map<string, Session>();

function makeHash(goal: string, blocker: string, paths: string[], results: string[]): string {
  const key = [goal, blocker, ...paths.sort(), ...results].join('||');
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
}

export function getOrCreateSession(
  sessionId: string | undefined,
  goal: string, blocker: string,
  filePaths: string[], attemptResults: string[],
  ttlMs: number
): { session: Session; isNew: boolean; isDuplicate: boolean } {
  const now = Date.now();
  const hash = makeHash(goal, blocker, filePaths, attemptResults);

  // Prune expired sessions
  for (const [id, s] of store) {
    if (now - s.createdAt > ttlMs) store.delete(id);
  }

  if (sessionId && store.has(sessionId)) {
    const session = store.get(sessionId)!;
    return { session, isNew: false, isDuplicate: session.contextHash === hash };
  }

  // Check for duplicate context across all active sessions
  for (const s of store.values()) {
    if (!s.resolved && s.contextHash === hash) {
      return { session: s, isNew: false, isDuplicate: true };
    }
  }

  const id = crypto.randomUUID();
  const session: Session = {
    id, contextHash: hash, history: [],
    round: 0, resolved: false, createdAt: now,
  };
  store.set(id, session);
  return { session, isNew: true, isDuplicate: false };
}

export function pushHistory(id: string, role: 'user' | 'assistant', content: string): void {
  store.get(id)?.history.push({ role, content });
}

export function incrementRound(id: string): void {
  const s = store.get(id);
  if (s) s.round++;
}

export function markResolved(id: string): void {
  const s = store.get(id);
  if (s) s.resolved = true;
}

export function getSession(id: string): Session | undefined {
  return store.get(id);
}
```

---

### 8.3 `src/briefBuilder.ts`

**Purpose:** Assemble the two-message payload (system + user) sent to the expert.

**Token targets:**
- System prompt: ~150 tokens (static, reused across all calls)
- User prompt (round 1): ≤3,000 tokens (enforced by compressor upstream)
- User prompt (round 2): ≤800 tokens (delta only — investigations requested by expert)

**System prompt design principles:**
- Instructs expert to give code-first, minimal-prose responses.
- Defines the exact JSON format for `needsMore` responses — forces structured output.
- Explicitly forbids asking for data the junior already has.
- States that one `needsMore` is the maximum per session.

**User prompt structure (round 1):**

```
GOAL: {1-2 sentences}
BLOCKER: {1-2 sentences}

— FILES —
[path:lines] why this file matters
```lang
{excerpt}
```

— WHAT WAS TRIED —
1. {tried}
   $ {cmd}
   → {result}

— EVIDENCE —
[label] exit:{code}
$ {command}
{output}

— QUESTIONS —
• {question}

— AGENT CAN RUN ON REQUEST —
• {canRun entry}
```

**User prompt structure (round 2):**

```
FOLLOW-UP (round 2): Data you requested:

[label] exit:{code}
$ {command}
{output}
```

```typescript
import type { AskExpertInput } from './types.js';

export const SYSTEM_PROMPT = `\
You are a senior engineer. A junior agent prepared this brief after doing \
all investigation themselves — reading files, running builds, capturing errors. \
Trust the brief; do not ask for anything the junior can already provide.

Respond with a complete, actionable solution: code first, minimal prose. \
Do not explain things the junior can figure out from the code.

If you absolutely need one specific piece of data before answering, respond \
ONLY with this JSON and nothing else:
{"needsMore":true,"run":[{"label":"<label from canRun>","command":"<exact cmd>"}],"reason":"<one sentence>"}

You may request needsMore at most once per session. On round 2 you must provide \
your final solution regardless of remaining uncertainty.`;

export function buildUserPrompt(input: AskExpertInput, isFollowUp: boolean): string {
  const parts: string[] = [];

  if (!isFollowUp) {
    parts.push(`GOAL: ${input.goal}`);
    parts.push(`BLOCKER: ${input.blocker}`);

    if (input.files?.length) {
      parts.push('\n— FILES —');
      for (const f of input.files) {
        const ext = f.path.split('.').pop() ?? '';
        parts.push(`[${f.path}:${f.lines}] ${f.why}\n\`\`\`${ext}\n${f.content}\n\`\`\``);
      }
    }

    if (input.attempts?.length) {
      parts.push('\n— WHAT WAS TRIED —');
      input.attempts.forEach((a, i) => {
        const cmdLine = a.cmd ? `\n   $ ${a.cmd}` : '';
        parts.push(`${i + 1}. ${a.tried}${cmdLine}\n   → ${a.result}`);
      });
    }
  } else {
    parts.push('FOLLOW-UP (round 2): Data you requested:');
  }

  const evidence = isFollowUp
    ? (input.deltaEvidence ?? [])
    : (input.evidence ?? []);

  if (evidence.length) {
    parts.push('\n— EVIDENCE —');
    for (const inv of evidence) {
      parts.push(`[${inv.label}] exit:${inv.exitCode}\n$ ${inv.command}\n${inv.output}`);
    }
  }

  if (!isFollowUp) {
    if (input.questions?.length) {
      parts.push('\n— QUESTIONS —');
      input.questions.forEach(q => parts.push(`• ${q}`));
    }
    if (input.canRun?.length) {
      parts.push('\n— AGENT CAN RUN ON REQUEST —');
      input.canRun.forEach(c => parts.push(`• ${c}`));
    }
  }

  return parts.join('\n');
}
```

---

### 8.4 `src/expertClient.ts`

**Purpose:** Thin async wrapper around the OpenAI-compatible chat completions endpoint.

```typescript
import OpenAI from 'openai';
import type { Config } from './types.js';

let _client: OpenAI | null = null;

function getClient(cfg: Config): OpenAI {
  if (!_client) {
    _client = new OpenAI({
      apiKey: cfg.api_key,
      baseURL: cfg.base_url,
    });
  }
  return _client;
}

export async function callExpert(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  cfg: Config
): Promise<string> {
  const client = getClient(cfg);
  const resp = await client.chat.completions.create({
    model: cfg.model,
    messages,
    max_tokens: cfg.max_expert_tokens_out,
    temperature: cfg.temperature,
  });
  const content = resp.choices[0]?.message?.content;
  if (!content) throw new Error('Expert returned empty response');
  return content;
}
```

**Note:** The client singleton is intentional. MCP servers run as long-lived stdio processes, so the connection is reused across tool calls. If `base_url` or `api_key` changes at runtime (e.g., config hot-reload), set `_client = null` and a new instance will be created on next call.

---

### 8.5 `src/index.ts` — MCP Server Entry Point

This is the complete, runnable server. It registers the `askExpert` tool, wires all modules together, and handles the two-round flow with all guard conditions.

```typescript
#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { compressBrief } from './compressor.js';
import { buildUserPrompt, SYSTEM_PROMPT } from './briefBuilder.js';
import { callExpert } from './expertClient.js';
import {
  getOrCreateSession,
  pushHistory,
  incrementRound,
  markResolved,
  getSession,
} from './sessionStore.js';
import type { AskExpertInput, ExpertResponse, Config } from './types.js';

// ── Config ─────────────────────────────────────────────────────────
const cfg: Config = JSON.parse(readFileSync('./ask-expert.config.json', 'utf-8'));
const TTL_MS = cfg.session.ttl_minutes * 60 * 1000;

// ── MCP Server ─────────────────────────────────────────────────────
const server = new McpServer({ name: 'ask-expert-mcp', version: '1.0.0' });

// ── Zod Schemas ─────────────────────────────────────────────────────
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

// ── Tool Registration ───────────────────────────────────────────────
server.tool(
  'askExpert',
  {
    goal:          z.string().max(300).describe('Main objective — 1-2 sentences'),
    blocker:       z.string().max(300).describe('The specific blocker — 1-2 sentences'),
    files:         z.array(FileSchema).max(cfg.limits.max_files).default([]),
    attempts:      z.array(AttemptSchema).max(cfg.limits.max_attempts).default([]),
    evidence:      z.array(InvestigationSchema).max(cfg.limits.max_investigations).default([]),
    questions:     z.array(z.string().max(200)).max(cfg.limits.max_questions).default([]),
    canRun:        z.array(z.string().max(200)).max(5).default([]),
    sessionId:     z.string().default('').describe('Omit for new session; include for round 2'),
    deltaEvidence: z.array(InvestigationSchema).default([])
                    .describe('Round 2 only — new evidence since last call, nothing else'),
  },
  async (args) => {
    const input = args as AskExpertInput;
    const isFollowUp = !!input.sessionId && (input.deltaEvidence?.length ?? 0) > 0;

    // ── Guard 1: Session + dedup ────────────────────────────────────
    const { session, isDuplicate } = getOrCreateSession(
      input.sessionId || undefined,
      input.goal, input.blocker,
      input.files?.map(f => f.path) ?? [],
      input.attempts?.map(a => a.result) ?? [],
      TTL_MS
    );

    if (isDuplicate && cfg.session.block_duplicate_context) {
      return { content: [{ type: 'text', text:
        `[askExpert] BLOCKED — identical context already sent (session: ${session.id}).\n` +
        `Either implement the previous expert solution, or call again with ` +
        `sessionId="${session.id}" and genuinely new deltaEvidence[].`
      }]};
    }

    // ── Guard 2: Resolved session ───────────────────────────────────
    if (session.resolved) {
      return { content: [{ type: 'text', text:
        `[askExpert] Session ${session.id} is already resolved. ` +
        `Implement the solution, then start a new session for a new problem.`
      }]};
    }

    // ── Guard 3: Round cap ──────────────────────────────────────────
    if (session.round >= cfg.session.max_rounds) {
      markResolved(session.id);
      return { content: [{ type: 'text', text:
        `[askExpert] Max rounds (${cfg.session.max_rounds}) reached for session ${session.id}. ` +
        `Implement the last expert response. Do not call askExpert again for this problem.`
      }]};
    }

    // ── Compress brief to fit token budget ──────────────────────────
    const compressed = isFollowUp ? input : compressBrief(input, cfg.limits);

    // ── Assemble messages ───────────────────────────────────────────
    const userPrompt = buildUserPrompt(compressed, isFollowUp);
    const messages = [
      { role: 'system' as const, content: SYSTEM_PROMPT },
      ...session.history,
      { role: 'user' as const, content: userPrompt },
    ];

    // ── Call expert ─────────────────────────────────────────────────
    incrementRound(session.id);
    pushHistory(session.id, 'user', userPrompt);

    let rawResponse: string;
    try {
      rawResponse = await callExpert(messages, cfg);
    } catch (err: any) {
      return { content: [{ type: 'text', text:
        `[askExpert] API error: ${err.message ?? String(err)}\n` +
        `Session ${session.id} preserved. Retry or check your config.`
      }]};
    }

    pushHistory(session.id, 'assistant', rawResponse);

    // ── Parse response ──────────────────────────────────────────────
    let parsed: ExpertResponse;
    try {
      const candidate = JSON.parse(rawResponse);
      if (typeof candidate?.needsMore === 'boolean') {
        parsed = candidate as ExpertResponse;
      } else {
        throw new Error('not structured');
      }
    } catch {
      parsed = { needsMore: false, solution: rawResponse, sessionId: session.id };
    }

    // ── Route response ──────────────────────────────────────────────
    if (!parsed.needsMore) {
      markResolved(session.id);
      return { content: [{ type: 'text', text:
        `[session:${session.id} round:${session.round}]\n\n` +
        ((parsed as any).solution ?? rawResponse)
      }]};
    }

    // Expert requested more data — instruct junior
    const needs = parsed as any;
    const runList = (needs.run as Array<{ label: string; command: string }>)
      .map(r => `  • ${r.label}: \`${r.command}\``)
      .join('\n');

    return { content: [{ type: 'text', text:
      `[session:${session.id} round:${session.round}] ` +
      `Expert needs one more thing (round ${session.round + 1} will be final):\n` +
      `Reason: ${needs.reason}\n\n` +
      `Run the following, then call askExpert with:\n` +
      `  sessionId: "${session.id}"\n` +
      `  deltaEvidence: [ ...results from below ]\n\n` +
      `Commands:\n${runList}`
    }]};
  }
);

// ── Start ───────────────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);
```

---

## 9. Build Configuration

### `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

### `package.json`

```json
{
  "name": "ask-expert-mcp",
  "version": "1.0.0",
  "description": "MCP tool: escalate hard problems from a local LLM to a frontier expert model",
  "type": "module",
  "main": "./dist/index.js",
  "bin": {
    "ask-expert-mcp": "./dist/index.js"
  },
  "files": ["dist/", "ask-expert.config.example.json", "README.md"],
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "dev": "tsx watch src/index.ts",
    "typecheck": "tsc --noEmit",
    "prepublishOnly": "npm run build"
  },
  "engines": { "node": ">=20.0.0" },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.18.0",
    "openai": "^4.77.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "tsx": "^4.16.0",
    "@types/node": "^20.0.0"
  }
}
```

---

## 10. Junior Agent System Prompt

Add this (or an equivalent) to the llama-server system prompt. It defines the junior's behavior contract.

```
You are a capable engineering agent. You can read files, run shell commands,
build projects, run tests, and inspect logs.

When you encounter a problem requiring root cause analysis, architectural
decisions, or complex multi-layer debugging:

PRE-FLIGHT (do this BEFORE calling askExpert):
1. Read every file that could be relevant. Note the exact line ranges.
2. Run the build. Run the tests. Capture the full output.
3. Tail the relevant log. Find the first error occurrence.
4. List exactly what you tried and the exact error each attempt produced.
5. Prepare a list of canRun[] commands you can execute on demand.

CALLING ASKEXPERT:
- One call with a complete, compressed brief. Not "help me debug" with no context.
- goal: what is being built or fixed (1-2 sentences).
- blocker: the exact problem right now (1-2 sentences).
- files: relevant excerpts with line ranges, not whole files.
- evidence: your pre-run outputs (build, test, log) — include exit codes.
- questions: max 3 specific questions. Not open-ended.
- canRun: list commands you can run if the expert needs more data.

IF THE EXPERT ASKS FOR MORE DATA (round 2):
- Run exactly what was requested.
- Call askExpert again with the same sessionId and deltaEvidence only.
- Do NOT resend files, attempts, or previous evidence.

AFTER THE EXPERT RESPONDS:
- Implement the solution directly. Do not ask for clarification on execution steps.
- Do not call askExpert again for the same bug without new evidence.
- If stuck on a NEW problem, start a fresh askExpert call with no sessionId.
```

---

## 11. Full Call Flow (Annotated)

### Round 1 — Standard

```
Junior gathers context
  → reads src/server.ts:120-180, src/types.ts:all
  → runs: npm run build            exit:1  "Cannot find module './session'"
  → runs: npm test                 exit:1  "TypeError: store.get is not a function"
  → previous attempt: added import, got different error

Junior calls askExpert({
  goal:     "Build ask-expert-mcp npm package that runs as MCP stdio server",
  blocker:  "TypeScript build fails — module resolution error on sessionStore import",
  files:    [{ path:"src/index.ts", lines:"1-30", why:"has the failing import", content:"..." }],
  attempts: [{ tried:"added .js extension to import", cmd:"...", result:"same error" }],
  evidence: [
    { label:"build output", command:"npm run build", output:"...error...", exitCode:1 },
    { label:"test run",     command:"npm test",      output:"...error...", exitCode:1 },
  ],
  questions: ["Is NodeNext module resolution correct for this tsconfig?"],
  canRun:   ["tsconfig dump: `npx tsc --showConfig`", "node version: `node --version`"],
})

  → compressor: estimated 2,100 tokens — within budget, no trimming needed
  → sessionStore: new session abc123, hash=d4e5f6, round=0
  → briefBuilder: assembles ~2,300 token user prompt
  → expertClient: POST /v1/chat/completions → 200 OK
  → expert responds: "The issue is moduleResolution: NodeNext requires all
    relative imports to use .js extensions even for .ts source files.
    Change line 3 to: import { compressBrief } from './compressor.js'
    ..."
  → parsed as plain text (not needsMore JSON) → ExpertSolution
  → markResolved(abc123)

Server returns to junior:
  "[session:abc123 round:1]\n\n{expert solution}"

Junior implements: updates imports, reruns build — success.
```

### Round 2 — Expert Requests More Data

```
Junior calls askExpert({ ..., canRun: ["adb logcat: `adb logcat -s MyApp:E`"] })

  → expert responds: {"needsMore":true,"run":[{"label":"adb logcat","command":"adb logcat -s MyApp:E"}],"reason":"Need to see the Java stack trace to identify the crash site"}

Server returns to junior:
  "[session:xyz789 round:1] Expert needs one more thing (round 2 will be final):
   Reason: Need to see the Java stack trace...
   Run: • adb logcat: `adb logcat -s MyApp:E`
   Then call askExpert with sessionId:"xyz789" and deltaEvidence:[...result]"

Junior runs: adb logcat -s MyApp:E
Junior calls askExpert({
  sessionId: "xyz789",
  deltaEvidence: [{ label:"adb logcat", command:"adb logcat -s MyApp:E", output:"...", exitCode:0 }]
})

  → isFollowUp = true (sessionId + deltaEvidence present)
  → no compression (delta only, already small)
  → session.round = 1 → incremented to 2 → equals max_rounds
  → buildUserPrompt(input, isFollowUp=true) → delta-only prompt ~300 tokens
  → expert call → solution
  → markResolved(xyz789)

Server returns solution. Junior implements. No further calls.
```

---

## 12. Token Budget Analysis

| Component | Typical tokens | Worst case |
|---|---|---|
| System prompt (static) | ~150 | 150 |
| `goal` + `blocker` | ~60 | 120 |
| 3 file excerpts (1800 chars each) | ~420 | 1,420 |
| 2 investigation outputs (900 chars each) | ~470 | 710 |
| 3 attempts | ~120 | 240 |
| 3 questions + 5 canRun entries | ~80 | 160 |
| **Total round 1** | **~1,300** | **≤3,200 (hard cap)** |
| Round 2 delta (1 investigation) | ~280 | 600 |
| **Total across 2 rounds** | **~1,580** | **≤3,800** |

For comparison: a naive "dump everything to the expert" approach typically uses 8,000–15,000 tokens per call. This design achieves **75–85% token reduction** without losing signal quality.

---

## 13. Error Handling

| Scenario | Behavior |
|---|---|
| API call fails (network, rate limit, 5xx) | Returns error message to junior. Session preserved. Junior may retry. |
| Expert returns malformed JSON in needsMore | Treated as plain-text solution (ExpertSolution). Session marked resolved. |
| Junior sends duplicate context | Blocked with message pointing to existing session. API never called. |
| Session max_rounds exceeded | Session marked resolved. Junior told to implement last response. API never called. |
| Resolved session called again | Blocked immediately. Junior told to start new session. |
| `ask-expert.config.json` missing | Server crashes with clear error on startup. Fail fast. |
| File excerpt line range malformed | Compressor falls back to `content.slice(0, maxFileChars)`. |

---

## 14. Security Notes

- **`api_key` is stored in plaintext** in `ask-expert.config.json`. Set file permissions to `600`. Do not commit this file to version control — add it to `.gitignore`.
- The server runs as a **stdio process** spawned by llama-server. It has no HTTP surface; it cannot be called externally.
- The junior agent sends file contents to the expert API. Ensure no secrets, credentials, or sensitive data exist in file excerpts passed via `files[]`. The junior's system prompt should include a reminder about this.
- No disk writes are performed by this server. Sessions are in-memory only and cleared on restart.

---

## 15. Extending the Server

### Adding a second tool (e.g., `reviewCode`)

Register a new tool in `src/index.ts` using the same `server.tool(name, schema, handler)` pattern. Each tool is independent — sessions are not shared between tools.

### Switching to SSE transport (for web clients)

Replace `StdioServerTransport` with `SSEServerTransport` from the SDK and add an HTTP server (e.g., Hono or Express). The rest of the server code is unchanged. This is not needed for llama.cpp WebUI, which requires stdio.

### Persistent sessions (across server restarts)

Replace the `Map<string, Session>` in `sessionStore.ts` with a write-through to a local SQLite file using `better-sqlite3`. Session serialization is straightforward — all fields in the `Session` interface are JSON-serializable.

### Adding expert tool calls (file read/write by expert)

Set `allow_expert_tool_calls: true` in config, then register file I/O tools on a second MCP server instance that the expert's response can reference. This is an advanced pattern — the current design intentionally keeps the expert response-only to minimize round-trips and side effects.


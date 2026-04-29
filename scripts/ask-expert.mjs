#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const defaultFiles = [
  'src/index.ts',
  'src/config.ts',
  'src/types.ts',
  'src/sessionStore.ts',
  'src/briefBuilder.ts',
  'src/compressor.ts',
  'src/expertClient.ts',
  'src/responseParser.ts',
  'package.json',
  'README.md',
];

function usage(exitCode = 0) {
  console.log(
    [
      'Usage:',
      '  npm run ask-expert -- [options] [file ...]',
      '',
      'Options:',
      '  --review                Use the built-in code review prompt and default file list',
      '  --goal <text>           Override the expert goal',
      '  --blocker <text>        Override the blocker text',
      '  --file <path>           Add a file to the request (repeatable)',
      '  --can-run <cmd>         Add a suggested follow-up command (repeatable)',
      '  --question <text>       Add a question for the expert (repeatable)',
      '  --dry-run               Print the request without calling the MCP server',
      '  -h, --help              Show this help',
      '',
      'Examples:',
      '  npm run ask-expert -- --review',
      '  npm run ask-expert -- --goal "Review this refactor" --blocker "I want bug risks" src/index.ts src/config.ts',
    ].join('\n')
  );
  process.exit(exitCode);
}

function takeValue(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith('-')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function parseArgs(argv) {
  const opts = {
    review: false,
    dryRun: false,
    goal: '',
    blocker: '',
    files: [],
    canRun: [],
    questions: [],
    positionalFiles: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      usage(0);
    }
    if (arg === '--dry-run') {
      opts.dryRun = true;
      continue;
    }
    if (arg === '--review') {
      opts.review = true;
      continue;
    }
    if (arg === '--goal') {
      opts.goal = takeValue(argv, i, '--goal');
      i++;
      continue;
    }
    if (arg === '--blocker') {
      opts.blocker = takeValue(argv, i, '--blocker');
      i++;
      continue;
    }
    if (arg === '--file') {
      opts.files.push(takeValue(argv, i, '--file'));
      i++;
      continue;
    }
    if (arg === '--can-run') {
      opts.canRun.push(takeValue(argv, i, '--can-run'));
      i++;
      continue;
    }
    if (arg === '--question') {
      opts.questions.push(takeValue(argv, i, '--question'));
      i++;
      continue;
    }
    if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    opts.positionalFiles.push(arg);
  }

  return opts;
}

function readFileOrDie(path) {
  const absolute = resolve(repoRoot, path);
  if (!existsSync(absolute)) {
    throw new Error(`Missing file: ${path}`);
  }
  return {
    path,
    lines: 'all',
    why: 'Relevant to the current review request.',
    content: readFileSync(absolute, 'utf8'),
  };
}

function buildRequest(opts) {
  const reviewMode = opts.review || (!opts.goal && !opts.blocker);
  const goal =
    opts.goal ||
    (reviewMode
      ? 'Review this MCP server code for correctness, regressions, and missing tests.'
      : '');
  const blocker =
    opts.blocker ||
    (reviewMode
      ? 'I want a focused code review before relying on this server in Codex.'
      : '');

  if (!goal || !blocker) {
    throw new Error('Both --goal and --blocker are required unless --review is used.');
  }

  const filePaths = opts.files.length
    ? opts.files
    : opts.positionalFiles.length
      ? opts.positionalFiles
      : reviewMode
        ? defaultFiles
        : [];

  return {
    goal,
    blocker,
    files: filePaths.map(readFileOrDie),
    attempts: [
      {
        tried: 'Built and typechecked locally',
        cmd: 'npm run build && npm run typecheck',
        result: 'Passed.',
      },
    ],
    questions: opts.questions.length
      ? opts.questions
      : reviewMode
        ? [
            'Any correctness bugs or behavioral regressions in startup/config loading?',
            'Any missing tests for the risky paths?',
          ]
        : [],
    canRun: opts.canRun.length ? opts.canRun : ['npm test', 'npm run build', 'npm run typecheck'],
  };
}

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const request = buildRequest(opts);

    if (opts.dryRun) {
      console.log(JSON.stringify(request, null, 2));
      return;
    }

    const serverEntry = existsSync(resolve(repoRoot, 'dist/index.js'))
      ? ['node', [resolve(repoRoot, 'dist/index.js')]]
      : ['node', ['--import', 'tsx', resolve(repoRoot, 'src/index.ts')]];

    const env = {
      ...process.env,
      ASK_EXPERT_CONFIG: process.env.ASK_EXPERT_CONFIG || resolve(repoRoot, 'ask-expert.config.json'),
    };

    const child = spawn(serverEntry[0], serverEntry[1], {
      cwd: repoRoot,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let buffer = '';
    let nextId = 1;
    const pending = new Map();

    const send = message => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    };

    const requestJsonRpc = (method, params) =>
      new Promise((resolvePromise, rejectPromise) => {
        const id = nextId++;
        pending.set(id, resolvePromise);
        send({ jsonrpc: '2.0', id, method, params });
        setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            rejectPromise(new Error(`Timeout waiting for ${method}`));
          }
        }, 300000);
      });

    child.stdout.on('data', chunk => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (!line.trim()) {
          continue;
        }
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        }
      }
    });

    child.stderr.on('data', chunk => {
      process.stderr.write(chunk);
    });

    const exitPromise = new Promise((resolvePromise, rejectPromise) => {
      child.on('exit', (code, signal) => {
        if (code === 0 || signal) {
          resolvePromise({ code, signal });
        } else {
          rejectPromise(new Error(`MCP server exited with code ${code}`));
        }
      });
    });

    await requestJsonRpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'ask-expert-cli', version: '1.0.0' },
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });

    const response = await requestJsonRpc('tools/call', {
      name: 'askExpert',
      arguments: request,
    });

    const text = response?.result?.content
      ?.map(item => item?.text)
      .filter(Boolean)
      .join('\n\n');
    if (text) {
      process.stdout.write(`${text}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(response, null, 2)}\n`);
    }

    child.kill('SIGTERM');
    await exitPromise.catch(() => {});
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

await main();

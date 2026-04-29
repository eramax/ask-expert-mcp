import type { AskExpertInput } from './types.js';

export const SYSTEM_PROMPT = `You are a senior engineer. A junior agent prepared this brief after doing all investigation themselves - reading files, running builds, capturing errors. Trust the brief; do not ask for anything the junior can already provide.

Respond with a complete, actionable solution: code first, minimal prose. Do not explain things the junior can figure out from the code.

If you absolutely need one specific piece of data before answering, respond ONLY with this JSON and nothing else:
{"needsMore":true,"run":[{"label":"<label from canRun>","command":"<exact cmd>"}],"reason":"<one sentence>"}

You may request needsMore at most once per session. On round 2 you must provide your final solution regardless of remaining uncertainty.`;

export function buildUserPrompt(input: AskExpertInput, isFollowUp: boolean): string {
  const parts: string[] = [];

  if (!isFollowUp) {
    parts.push(`GOAL: ${input.goal}`);
    parts.push(`BLOCKER: ${input.blocker}`);

    if (input.files?.length) {
      parts.push('\n— FILES —');
      for (const file of input.files) {
        const ext = file.path.includes('.') ? (file.path.split('.').pop() ?? '') : '';
        parts.push(`[${file.path}:${file.lines}] ${file.why}\n\`\`\`${ext}\n${file.content}\n\`\`\``);
      }
    }

    if (input.attempts?.length) {
      parts.push('\n— WHAT WAS TRIED —');
      input.attempts.forEach((attempt, index) => {
        const cmdLine = attempt.cmd ? `\n   $ ${attempt.cmd}` : '';
        parts.push(`${index + 1}. ${attempt.tried}${cmdLine}\n   → ${attempt.result}`);
      });
    }
  } else {
    parts.push('FOLLOW-UP (round 2): Data you requested:');
  }

  const evidence = isFollowUp ? (input.deltaEvidence ?? []) : (input.evidence ?? []);
  if (evidence.length) {
    parts.push('\n— EVIDENCE —');
    for (const investigation of evidence) {
      parts.push(
        `[${investigation.label}] exit:${investigation.exitCode}\n$ ${investigation.command}\n${investigation.output}`
      );
    }
  }

  if (!isFollowUp) {
    if (input.questions?.length) {
      parts.push('\n— QUESTIONS —');
      input.questions.forEach(question => parts.push(`• ${question}`));
    }

    if (input.canRun?.length) {
      parts.push('\n— AGENT CAN RUN ON REQUEST —');
      input.canRun.forEach(command => parts.push(`• ${command}`));
    }
  }

  return parts.join('\n');
}

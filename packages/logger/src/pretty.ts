import { FRAME_MARK } from "./serialize-error.js";

const COLORS: Record<string, number> = {
  trace: 90, debug: 36, info: 34, success: 32, warn: 33, error: 31, fatal: 35,
};

// A frame of any engine: `\tat run (a.js:1:2)`, `run@a.js:1:2`.
const FRAME_LINE = /^\s+at |:\d+:\d+\)?$/;

/** What a stack has besides the type and the message, which are printed already. */
function formatStack(stack: string, message: string): string {
  const firstFrame = stack.indexOf(FRAME_MARK);
  // An empty message, or an empty censor in its place, is not found: it would be found everywhere.
  let start = message ? stack.indexOf(message) : -1;

  // The message changed after the stack was made, and a frame happens to hold the new text.
  if (firstFrame !== -1 && start > firstFrame) start = -1;

  if (start === -1) {
    if (firstFrame !== -1) return stack.slice(firstFrame);

    // The other lines can hold the old message, or one that is redacted.
    return stack.split('\n').filter((line) => FRAME_LINE.test(line)).map((line) => `\n${line}`).join('');
  }

  const end = start + message.length;
  // Node writes the position of a syntax error before the message, and nowhere else.
  const position = stack.slice(0, Math.max(stack.lastIndexOf('\n', start - 1), 0)).trimEnd();
  // The message can hold frames of its own. A stack without frames keeps the lines after the message.
  const frames = stack.indexOf(FRAME_MARK, end);
  const rest = frames === -1 ? stack.indexOf('\n', end) : frames;

  return (position && `\n${position}`) + (rest === -1 ? '' : stack.slice(rest));
}

/** Prints a record of `serializeError`, which is bounded, or the censor in the place of one. */
function formatError(record: unknown): string {
  if (typeof record !== 'object' || record === null) return String(record);

  const { type, code, message, stack, errors, cause } = record as Record<string, unknown>;
  const text = String(message ?? '');
  let output = `${String(type ?? 'Error')}${code === undefined ? '' : ` [${String(code)}]`}: ${text}`;

  if (typeof stack === 'string') output += formatStack(stack, text);

  if (errors !== undefined) {
    for (const error of Array.isArray(errors) ? errors : [errors]) output += `\n  - ${formatError(error).replaceAll('\n', '\n    ')}`;
  }

  return cause === undefined ? output : `${output}\nCaused by: ${formatError(cause)}`;
}

export function createPrettyStream(write: (text: string) => void): { write(line: string): void } {
  return {
    write(line) {
      const record = JSON.parse(line) as Record<string, unknown>;
      const { time, level, service, msg, err, ...fields } = record;
      const date = new Date(String(time));
      const clock = Number.isNaN(date.getTime()) ? '--:--:--' : date.toTimeString().slice(0, 8);
      const label = String(level ?? '').toUpperCase();
      const color = COLORS[String(level)];
      const formattedLevel = process.stdout.isTTY && color ? `\u001b[${color}m${label}\u001b[0m` : label;
      const values = Object.entries(fields).map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`);
      let output = [clock, formattedLevel, service, msg, ...values].filter((part) => part !== undefined && part !== '').join(' ');

      if (err !== undefined) output += ` ${formatError(err)}`;
      write(`${output}\n`);
    },
  };
}

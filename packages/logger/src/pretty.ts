import { FRAME_MARK } from "./serialize-error.js";

const COLORS: Record<string, number> = {
  trace: 90, debug: 36, info: 34, success: 32, warn: 33, error: 31, fatal: 35,
};

/** What a stack has besides the type and the message, which are printed already. */
function formatStack(stack: string, message: string): string {
  const start = stack.indexOf(message);
  // Node writes the position of a syntax error before the message, and nowhere else.
  const position = start === -1 ? '' : stack.slice(0, Math.max(stack.lastIndexOf('\n', start - 1), 0)).trimEnd();
  // The message can hold frames of its own.
  const frames = stack.indexOf(FRAME_MARK, start === -1 ? 0 : start + message.length);

  return (position && `\n${position}`) + (frames === -1 ? '' : stack.slice(frames));
}

/** Prints a record of `serializeError`, which is bounded, or the censor in the place of one. */
function formatError(record: unknown): string {
  if (typeof record !== 'object' || record === null) return String(record);

  const { type, code, message, stack, errors, cause } = record as Record<string, unknown>;
  const text = String(message ?? '');
  let output = `${String(type ?? 'Error')}${code === undefined ? '' : ` [${String(code)}]`}: ${text}`;

  if (typeof stack === 'string') output += formatStack(stack, text);

  if (Array.isArray(errors)) {
    for (const error of errors) output += `\n  - ${formatError(error).replaceAll('\n', '\n    ')}`;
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

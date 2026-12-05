import type { ESLint, Rule, SourceCode } from "eslint";

import type { Violation } from "./types.js";

import { checkImport, checkPath, isExemptPath } from "./check.js";
import { manifest } from "./manifest.js";
import { formatMessage } from "./message.js";

type Node = NonNullable<Parameters<SourceCode["getText"]>[0]>;

/** Counts real lines: a trailing newline does not start another line. */
function countLines(lines: readonly string[]): number {
  return lines.at(-1) === "" ? lines.length - 1 : lines.length;
}

const HOOK_NAME = /^use[A-Z]/;

function report(
  context: Rule.RuleContext,
  node: Node,
  violations: Violation[],
): void {
  for (const violation of violations) {
    context.report({ message: violation.message, node });
  }
}

const fileRole: Rule.RuleModule = {
  create(context) {
    return {
      Program(node) {
        for (const violation of checkPath(context.filename, context.cwd)) {
          context.report({
            loc: { column: 0, line: 1 },
            message: violation.message,
            node,
          });
        }
      },
    };
  },
  meta: {
    docs: { description: "Enforce the nexload file naming and role slot." },
    schema: [],
    type: "problem",
  },
};

const importBoundary: Rule.RuleModule = {
  create(context) {
    function check(source: unknown): void {
      const node = source as { type?: string; value?: unknown } | null;

      if (
        node?.type !== "Literal" ||
        typeof node.value !== "string"
      ) {
        return;
      }

      report(
        context,
        source as unknown as Node,
        checkImport(context.filename, node.value, context.cwd),
      );
    }

    return {
      ExportAllDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => {
        if (node.source) check(node.source);
      },
      ImportDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
  meta: {
    docs: { description: "Enforce module import boundaries." },
    schema: [],
    type: "problem",
  },
};

type FunctionLike = Node & { body: Node; loc?: Node["loc"] };

function isFunctionInit(
  node: Node | null | undefined,
): node is FunctionLike {
  return (
    node?.type === "ArrowFunctionExpression" ||
    node?.type === "FunctionExpression"
  );
}

const localUnitSize: Rule.RuleModule = {
  create(context) {
    if (isExemptPath(context.filename, context.cwd)) return {};

    const { fileMaxLines, localUnitMaxLines } = manifest.thresholds;
    const { sourceCode } = context;

    function hasIndependentComplexity(root: Node): boolean {
      const keys = sourceCode.visitorKeys;
      const stack: unknown[] = [root];

      while (stack.length > 0) {
        const current = stack.pop() as { callee?: unknown; type?: string };

        if (current.type === "CallExpression") {
          const callee = current.callee as { name?: string; type?: string };

          if (
            callee.type === "Identifier" &&
            callee.name !== undefined &&
            (HOOK_NAME.test(callee.name) || callee.name === "match")
          ) {
            return true;
          }
        }

        for (const key of keys[current.type ?? ""] ?? []) {
          const child = (current as Record<string, unknown>)[key];

          if (Array.isArray(child)) {
            stack.push(...child.filter(Boolean));
          } else if (child) {
            stack.push(child);
          }
        }
      }

      return false;
    }

    function inspect(unit: Node, body: Node): void {
      const loc = unit.loc;

      if (!loc) return;

      const lines = loc.end.line - loc.start.line + 1;

      if (lines > localUnitMaxLines && hasIndependentComplexity(body)) {
        context.report({
          message: formatMessage(
            "CD-08",
            `${lines} lines with hooks or match; limit ${localUnitMaxLines}`,
          ),
          node: unit,
        });
      }
    }

    function inspectStatement(statement: Node): void {
      if (statement.type === "FunctionDeclaration") {
        inspect(statement, statement.body);

        return;
      }

      if (statement.type !== "VariableDeclaration") return;

      for (const declarator of statement.declarations) {
        if (isFunctionInit(declarator.init)) {
          inspect(declarator, declarator.init.body);
        }
      }
    }

    return {
      Program(program) {
        for (const statement of program.body) {
          inspectStatement(statement as Node);
        }
      },
      "Program:exit"(program) {
        if (countLines(sourceCode.lines) > fileMaxLines) {
          context.report({
            loc: { column: 0, line: 1 },
            message: formatMessage("CD-08", `file over ${fileMaxLines} lines`),
            node: program,
          });
        }
      },
    };
  },
  meta: {
    docs: { description: "Limit local unit and file size." },
    schema: [],
    type: "suggestion",
  },
};

export const doctrinePlugin: ESLint.Plugin = {
  meta: { name: "nexload-doctrine" },
  rules: {
    "file-role": fileRole,
    "import-boundary": importBoundary,
    "local-unit-size": localUnitSize,
  },
};

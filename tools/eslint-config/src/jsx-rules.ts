import type { ESLint, Rule } from "eslint";

// Two checks of eslint-plugin-react that @eslint-react leaves to TypeScript.
// They keep JSX in plain JavaScript files covered.

interface JsxName {
  type: string;
  name: string | JsxName;
  namespace?: JsxName;
}

interface JsxAttribute {
  type: "JSXAttribute";
  name: JsxName;
  value: { type: string; value?: unknown; expression?: JsxExpression } | null;
}

interface JsxExpression {
  type: string;
  value?: unknown;
}

interface JsxOpeningElement {
  attributes: (JsxAttribute | { type: "JSXSpreadAttribute" })[];
}

function nameOf(name: JsxName): string {
  const own = typeof name.name === "string" ? name.name : nameOf(name.name);

  return name.namespace === undefined ? own : `${nameOf(name.namespace)}:${own}`;
}

function isString(node: JsxExpression | null | undefined): boolean {
  return (
    node?.type === "TemplateLiteral" ||
    (node?.type === "Literal" && typeof node.value === "string")
  );
}

const noDuplicateProps: Rule.RuleModule = {
  create(context) {
    return {
      JSXOpeningElement(node: unknown) {
        const seen = new Set<string>();

        for (const attribute of (node as JsxOpeningElement).attributes) {
          if (attribute.type !== "JSXAttribute") {
            continue;
          }

          const name = nameOf(attribute.name);

          if (seen.has(name)) {
            context.report({
              data: { name },
              messageId: "duplicate",
              node: attribute as unknown as Rule.Node,
            });
          }

          seen.add(name);
        }
      },
    };
  },
  meta: {
    docs: { description: "Disallow the same prop twice on one element." },
    messages: {
      duplicate: "The prop `{{name}}` is set twice. Only the last one is used.",
    },
    schema: [],
    type: "problem",
  },
};

const noStringRefs: Rule.RuleModule = {
  create(context) {
    return {
      JSXAttribute(node: unknown) {
        const { name, value } = node as JsxAttribute;

        if (
          nameOf(name) === "ref" &&
          (isString(value) ||
            (value?.type === "JSXExpressionContainer" && isString(value.expression)))
        ) {
          context.report({ messageId: "stringRef", node: node as Rule.Node });
        }
      },
    };
  },
  meta: {
    docs: { description: "Disallow a string as ref." },
    messages: {
      stringRef: "React 19 removed string refs. Use `useRef` or a ref callback.",
    },
    schema: [],
    type: "problem",
  },
};

export const jsxPlugin: ESLint.Plugin = {
  meta: { name: "nexload-jsx" },
  rules: {
    "no-duplicate-props": noDuplicateProps,
    "no-string-refs": noStringRefs,
  },
};

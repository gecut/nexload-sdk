import { isRecord } from "../contract/validation.js";

export function getTreeValue (
  tree: unknown,
  segments: readonly string[]
): unknown {
  let current = tree;

  for (const segment of segments) {
    // Only own keys count: an operation may be named like a member of Object.prototype.
    if (!isRecord(current) || !Object.hasOwn(current, segment)) {
      return undefined;
    }

    current = current[segment];
  }

  return current;
}

export interface AssertTreeLeavesOptions {
  /** Accept a tree that does not name every operation. */
  allowMissing: boolean
  isLeaf: (value: unknown) => boolean
  /** What a leaf is, for the error messages. */
  label: string
}

export function assertTreeLeaves (
  tree: unknown,
  expectedNames: ReadonlySet<string>,
  { allowMissing, isLeaf, label, }: AssertTreeLeavesOptions
): void {
  if (!isRecord(tree)) {
    throw new TypeError(`${label} tree must be an object.`);
  }

  const actualNames = new Set<string>();
  collectLeaves(
    tree, [], actualNames, isLeaf, label
  );

  for (const name of actualNames) {
    if (!expectedNames.has(name)) {
      throw new TypeError(`Unknown ${label} leaf: ${name}`);
    }
  }

  if (!allowMissing) {
    for (const name of expectedNames) {
      if (!actualNames.has(name)) {
        throw new TypeError(`Missing ${label} leaf: ${name}`);
      }
    }
  }
}

function collectLeaves (
  node: Record<PropertyKey, unknown>,
  parentSegments: readonly string[],
  names: Set<string>,
  isLeaf: AssertTreeLeavesOptions["isLeaf"],
  label: string
): void {
  for (const [
    segment,
    value
  ] of Object.entries(node)) {
    const segments = [
      ...parentSegments,
      segment
    ];

    if (isLeaf(value)) {
      names.add(segments.join("."));
      continue;
    }

    if (!isRecord(value)) {
      throw new TypeError(`Invalid ${label} leaf: ${segments.join(".")}`);
    }

    collectLeaves(
      value, segments, names, isLeaf, label
    );
  }
}

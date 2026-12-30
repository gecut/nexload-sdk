import { isRecord } from "../contract/validation.js";

const OBJECT_MEMBERS = Object.prototype as unknown as Readonly<Record<string, unknown>>;

/**
 * Only own keys count: an operation may be named like a member of `Object.prototype`. Any other inherited value is
 * refused, because an access rule that is set in this way must not be lost without a word.
 */
export function getTreeValue (
  tree: unknown,
  segments: readonly string[]
): unknown {
  let current = tree;

  for (const segment of segments) {
    if (!isRecord(current)) {
      return undefined;
    }

    const value = current[segment];

    if (!Object.hasOwn(current, segment)) {
      if (value === undefined || value === OBJECT_MEMBERS[segment]) {
        return undefined;
      }

      throw new TypeError(`Inherited leaf: ${segments.join(".")}. Set it on the tree itself.`);
    }

    current = value;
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

    // No operation has a dot in a key. Joined, such a key would pass for the name of a nested operation.
    if (segment.includes(".")) {
      throw new TypeError(`Unknown ${label} leaf: ${segments.join(".")}`);
    }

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

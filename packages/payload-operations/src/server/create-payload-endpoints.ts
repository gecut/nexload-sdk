import type { Endpoint, PayloadRequest } from "payload";

import type {
  CMSOperationContract,
  CMSOperationsTree
} from "../contract/types.js";
import type {
  CMSOperationAccess,
  CMSOperationHandler,
  CreatePayloadEndpointsOptions
} from "./types.js";

import { flattenCMSOperations, normalizeBasePath } from "../contract/traversal.js";
import { createFrameworkError } from "../errors/built-in-errors.js";
import { createDefinedErrorFactories } from "../errors/defined-error.js";
import { DEFAULT_MAX_BODY_BYTES } from "./constants.js";
import { executeOperation, type OperationEntry } from "./execute-operation.js";
import { createErrorResponse, createPreflightResponse } from "./responses.js";
import {
  assertTreeLeaves,
  getTreeValue
} from "./tree.js";

export { DEFAULT_MAX_BODY_BYTES } from "./constants.js";

export function createPayloadEndpoints<
  const TOperations extends CMSOperationsTree
> (options: CreatePayloadEndpointsOptions<TOperations>): Endpoint[] {
  const accessConfig = options as {
    access?: {
      default?: unknown
      overrides?: unknown
    }
    maxBodyBytes?: unknown
  } | undefined;

  if (typeof accessConfig?.access?.default !== "function") {
    throw new TypeError("createPayloadEndpoints requires access.default.");
  }

  const rawMaxBodyBytes = accessConfig.maxBodyBytes;

  if (
    rawMaxBodyBytes !== undefined
    && (
      typeof rawMaxBodyBytes !== "number"
      || !Number.isInteger(rawMaxBodyBytes)
      || rawMaxBodyBytes <= 0
    )
  ) {
    throw new TypeError("maxBodyBytes must be a positive integer.");
  }

  const maxBodyBytes = typeof rawMaxBodyBytes === "number"
    ? rawMaxBodyBytes
    : DEFAULT_MAX_BODY_BYTES;

  const flattened = flattenCMSOperations(
    options.operations, options.basePath
  );
  const operationNames = new Set(flattened.map(({ name, }) => name));

  assertTreeLeaves(
    options.handlers, operationNames, "handler", false
  );

  if (options.access.overrides !== undefined) {
    assertTreeLeaves(
      options.access.overrides, operationNames, "access override", true
    );
  }

  const entries = new Map<string, OperationEntry>();

  for (const item of flattened) {
    const handler = getTreeValue(
      options.handlers, item.segments
    );
    const accessOverride = getTreeValue(
      options.access.overrides, item.segments
    );

    if (typeof handler !== "function") {
      throw new TypeError(`Missing handler leaf: ${item.name}`);
    }

    if (
      accessOverride !== undefined
      && typeof accessOverride !== "function"
    ) {
      throw new TypeError(`Invalid access override leaf: ${item.name}`);
    }

    entries.set(
      item.segments.join("/").toLowerCase(), {
        access: (accessOverride ?? options.access.default) as CMSOperationAccess,
        definition: item.definition,
        errors: createDefinedErrorFactories(item.definition),
        handler: handler as CMSOperationHandler<CMSOperationContract>,
        maxBodyBytes,
        metadata: Object.freeze({
          definition: item.definition,
          name: item.name,
          path: item.path,
        }),
      }
    );
  }

  // Payload compiles the path of each endpoint that it compares with a request, so a set registers one path for all
  // its operations. The path names them, because a wildcard would hide a second set on the same base path.
  const operationPaths = flattened.map(({ segments, }) => segments.join("/"));
  const path = `${normalizeBasePath(options.basePath)}/:operation(${operationPaths.join("|")})`;

  return [
    {
      handler: (req) => createPreflightResponse(req),
      method: "options",
      path,
    },
    {
      handler: (req) => {
        const entry = findEntry(entries, req);

        return entry === undefined
          ? createErrorResponse(
            req, createFrameworkError("NOT_FOUND", "Operation not found.")
          )
          : executeOperation(entry, req);
      },
      method: "post",
      path,
    }
  ];
}

/** Payload ignores letter case when it matches a path, but passes the path on as the client wrote it. */
function findEntry (
  entries: ReadonlyMap<string, OperationEntry>,
  req: PayloadRequest
): OperationEntry | undefined {
  const operationPath = req.routeParams?.operation;

  return typeof operationPath === "string"
    ? entries.get(operationPath.toLowerCase())
    : undefined;
}

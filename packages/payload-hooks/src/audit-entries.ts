export type AuditOperation = "create" | "update" | "delete" | "read" | "auth";

export type AuditEntry = { entry: Record<string, unknown>; message: string };
export type AuditUser = { collection?: unknown; id?: unknown } | null;
export type AuditDocument = {
  _status?: unknown;
  deletedAt?: unknown;
  id?: number | string;
} | null;

/** What the entry builders read from the arguments of an `afterChange` hook. */
export type AuditChange = {
  context?: { isRestoringVersion?: unknown };
  data?: AuditDocument;
  doc?: AuditDocument;
  operation: "create" | "update";
  previousDoc?: AuditDocument;
  user?: AuditUser;
};

type OperationResult = {
  docs?: unknown[];
  id?: number | string;
  user?: AuditUser;
} | null;

/** Who made the request. The ID alone does not name a user when two auth collections exist. */
function userFields(user?: AuditUser): Record<string, unknown> {
  if (user?.id == null) return {};

  return {
    userId: user.id,
    ...(typeof user.collection === "string" && { userCollection: user.collection }),
  };
}

/** With a status per locale the field is an object, which does not say what this change did, so it is left out. */
function statusField(doc?: AuditDocument): Record<string, unknown> {
  return typeof doc?._status === "string" ? { status: doc._status } : {};
}

/**
 * True for a draft that is saved over a draft. A change of `deletedAt` is not one: it moves the document into the trash
 * or out of it. `select` can leave the field out of the result, so the submitted value counts too. A restored version is
 * not one either: it can also replace the published document.
 */
export function isDraftSave({ context, data, doc, operation, previousDoc }: AuditChange): boolean {
  return operation === "update"
    && context?.isRestoringVersion !== true
    && doc?._status === "draft"
    && previousDoc?._status === "draft"
    && (doc.deletedAt ?? data?.deletedAt ?? null) === (previousDoc.deletedAt ?? null);
}

export function buildChangeEntry(
  collectionSlug: string,
  { doc, operation, user }: AuditChange,
): AuditEntry {
  const isCreate = operation === "create";

  return {
    entry: {
      event: isCreate ? "payload.document.created" : "payload.document.updated",
      collection: collectionSlug,
      operation,
      id: doc?.id,
      ...userFields(user),
      ...statusField(doc),
    },
    message: isCreate ? "Payload document created" : "Payload document updated",
  };
}

export function buildGlobalEntry(globalSlug: string, { doc, user }: AuditChange): AuditEntry {
  return {
    entry: {
      event: "payload.global.updated",
      global: globalSlug,
      operation: "update",
      ...userFields(user),
      ...statusField(doc),
    },
    message: "Payload global updated",
  };
}

export function buildDeleteEntry(
  collectionSlug: string,
  id?: number | string,
  user?: AuditUser,
): AuditEntry {
  return {
    entry: {
      event: "payload.document.deleted",
      collection: collectionSlug,
      operation: "delete",
      id,
      ...userFields(user),
    },
    message: "Payload document deleted",
  };
}

function buildReadEntry(
  collectionSlug: string,
  operation: string,
  result?: OperationResult,
  user?: AuditUser,
): AuditEntry | undefined {
  if (operation === "find") {
    return {
      entry: {
        event: "payload.documents.listed",
        collection: collectionSlug,
        operation,
        count: result?.docs?.length ?? 0,
        ...userFields(user),
      },
      message: "Payload documents listed",
    };
  }

  if (operation === "findByID") {
    return {
      entry: {
        event: "payload.document.read",
        collection: collectionSlug,
        operation,
        id: result?.id,
        ...userFields(user),
      },
      message: "Payload document read",
    };
  }

  return undefined;
}

function buildAuthEntry(
  collectionSlug: string,
  operation: string,
  result?: OperationResult,
): AuditEntry | undefined {
  if (operation === "login" || operation === "resetPassword") {
    const isLogin = operation === "login";

    return {
      entry: {
        event: isLogin ? "payload.auth.logged_in" : "payload.auth.password_reset",
        collection: collectionSlug,
        operation,
        ...userFields(result?.user),
      },
      message: isLogin ? "Payload user logged in" : "Payload password reset",
    };
  }

  if (operation === "forgotPassword") {
    return {
      entry: {
        event: "payload.auth.password_reset_requested",
        collection: collectionSlug,
        operation,
      },
      message: "Payload password reset requested",
    };
  }

  return undefined;
}

/** The entry of an `afterOperation` hook, or nothing when `operations` or the collection leaves the operation out. */
export function buildOperationEntry(
  collection: { auth?: unknown; slug: string },
  operation: string,
  operations: AuditOperation[],
  result?: OperationResult,
  user?: AuditUser,
): AuditEntry | undefined {
  const read = operations.includes("read")
    ? buildReadEntry(collection.slug, operation, result, user)
    : undefined;

  if (read) return read;

  return operations.includes("auth") && collection.auth
    ? buildAuthEntry(collection.slug, operation, result)
    : undefined;
}

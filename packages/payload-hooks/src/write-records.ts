import type { DatabaseAdapter, PayloadRequest, Where } from "payload";

import type { Transactions, TransactionState } from "./transactions.js";

import { writeContext } from "./registry.js";
import { isThenable } from "./transactions.js";

export type LastWrite = {
  /** True when the current flow wrote. Otherwise `state` belongs to the last write of any flow of the request. */
  known: boolean;
  /** The transaction of that write. Undefined when it ran outside any transaction, or when nothing was written. */
  state: TransactionState | undefined;
  /** The transaction of the last write of an operation that the flow started after its own write. */
  nested?: TransactionState | undefined;
};

export interface WriteRecords {
  /** The last write with `req`. */
  lastWrite(req: PayloadRequest): LastWrite;
  /** Forgets that the current flow wrote in this transaction. */
  forget(state: TransactionState | undefined): void;
}

/** Stands for one request, so that a record does not hold the request itself. */
type RequestToken = {
  /** The transaction of the last write of any flow. */
  state: TransactionState | undefined;
};

/** What one flow last wrote. A flow shares the object with the functions that it called after the write. */
type WriteRecord = LastWrite & {
  readonly token: RequestToken;
  /** The document that was written. Undefined for a write of several documents or without a known ID. */
  doc: string | undefined;
  /** The document whose versions the flow has read. It may write one of them next. */
  lookup: string | undefined;
};

/** The arguments of the adapter methods that say which document a call is about. */
type AdapterArgs = {
  collection?: string;
  collectionSlug?: string;
  global?: string;
  globalSlug?: string;
  id?: unknown;
  parent?: unknown;
  req?: Partial<PayloadRequest>;
  slug?: string;
  versionData?: { parent?: unknown };
  where?: Where;
};

type GetDocument = (args: AdapterArgs) => string | undefined;

type AdapterMethod = (args: AdapterArgs) => Promise<unknown>;

const documentKey = (
  collection: string | undefined,
  id: unknown,
): string | undefined =>
  collection && (typeof id === "string" || typeof id === "number")
    ? `collection:${collection}:${id}`
    : undefined;

const globalKey = (slug: string | undefined): string | undefined =>
  slug && `global:${slug}`;

const parentOf = (where: Where | undefined): unknown => {
  const parent = where?.parent;

  return parent && "equals" in parent ? parent.equals : undefined;
};

const unknownDocument: GetDocument = () => undefined;

/** The methods that write documents or globals. `create` is not here: only its answer has the ID. */
const DOCUMENT_WRITES = {
  createGlobal: ({ slug }) => globalKey(slug),
  deleteMany: unknownDocument,
  deleteOne: unknownDocument,
  updateGlobal: ({ slug }) => globalKey(slug),
  updateMany: unknownDocument,
  updateOne: ({ collection, id }) => documentKey(collection, id),
  upsert: unknownDocument,
} satisfies Partial<Record<keyof DatabaseAdapter, GetDocument>>;

/** The methods that write a version, with the document that the version belongs to. */
const VERSION_WRITES = {
  createGlobalVersion: ({ globalSlug }) => globalKey(globalSlug),
  createVersion: ({ collectionSlug, parent }) =>
    documentKey(collectionSlug, parent),
  updateGlobalVersion: ({ global }) => globalKey(global),
  updateVersion: ({ collection, versionData }) =>
    documentKey(collection, versionData?.parent),
} satisfies Partial<Record<keyof DatabaseAdapter, GetDocument>>;

/** The methods that read versions, with the document that the versions belong to. */
const VERSION_READS = {
  findGlobalVersions: ({ global }) => globalKey(global),
  findVersions: ({ collection, where }) =>
    documentKey(collection, parentOf(where)),
} satisfies Partial<Record<keyof DatabaseAdapter, GetDocument>>;

const REQUEST_TOKEN = Symbol("payload-hooks.request");

/**
 * The token of a request. It is a hidden property and not an entry of a `WeakMap`, because Payload passes some writes a
 * proxy of the request that its hooks get, and only a property is the same on both.
 */
function getToken(req: object): RequestToken {
  const tracked = req as { [REQUEST_TOKEN]?: RequestToken };
  const known = tracked[REQUEST_TOKEN];

  if (known) {
    return known;
  }

  const token: RequestToken = { state: undefined };
  // Does nothing on a frozen object, whose writes then stay unknown.
  Reflect.defineProperty(req, REQUEST_TOKEN, { value: token });

  return token;
}

/**
 * Records in which transaction each flow writes, so a callback can tell whether the data that it follows was saved.
 *
 * The documents of a bulk operation share one request, and with it one transaction ID. When one of them fails, Payload
 * removes the ID, and the request no longer tells who wrote before and who after the rollback.
 *
 * Payload awaits an adapter method in the function that later runs the hooks. A record that is entered in the
 * synchronous part of the method therefore reaches these hooks, and no other document. Each wrapper here is a plain
 * function for that reason.
 */
export function trackWrites(
  db: DatabaseAdapter,
  transactions: Transactions,
): WriteRecords {
  const ownRecord = (token: RequestToken): WriteRecord | undefined => {
    const record = writeContext.getStore() as WriteRecord | undefined;

    return record?.token === token ? record : undefined;
  };

  /** Whether the flow wrote this document and lost it. A version of it that comes later does not change that. */
  const isRolledBack = (own: WriteRecord, doc: string | undefined): boolean =>
    doc !== undefined && own.doc === doc && own.state?.outcome === "rolledBack";

  const recordWrite = (
    req: Partial<PayloadRequest>,
    doc: string | undefined,
    isVersion: boolean,
  ): WriteRecord => {
    const token = getToken(req);
    const id = req.transactionID;
    const write: LastWrite = isThenable(id)
      ? { known: false, state: token.state }
      : { known: true, state: id ? transactions.joined(id) : undefined };
    token.state = write.state;

    const own = ownRecord(token);

    if (own && isVersion && isRolledBack(own, doc)) {
      return own;
    }

    if (isVersion && own?.lookup && own.lookup === doc) {
      // An autosave writes the version deeper than it reads the versions. Only the object reaches the hooks from there.
      return Object.assign(own, write, { doc, lookup: undefined });
    }

    if (own) {
      own.nested = write.state;
    }

    const record: WriteRecord = { ...write, doc, lookup: undefined, token };
    writeContext.enterWith(record);

    return record;
  };

  const recordRead = (
    req: Partial<PayloadRequest>,
    doc: string | undefined,
  ): void => {
    if (!doc) {
      return;
    }

    const token = getToken(req);
    const own = ownRecord(token);

    writeContext.enterWith({
      doc: own?.doc,
      known: own?.known ?? false,
      lookup: doc,
      nested: own?.nested,
      state: own?.state,
      token,
    } satisfies WriteRecord);
  };

  const methods = db as unknown as Record<string, AdapterMethod | undefined>;

  /** Replaces the methods that the adapter has. */
  const wrap = (
    documents: Record<string, GetDocument>,
    call: (
      original: AdapterMethod,
      args: AdapterArgs,
      req: Partial<PayloadRequest>,
      doc: string | undefined,
    ) => Promise<unknown>,
  ): void => {
    for (const [name, getDocument] of Object.entries(documents)) {
      const original = methods[name]?.bind(db);

      if (original) {
        methods[name] = (args) =>
          args.req
            ? call(original, args, args.req, getDocument(args))
            : original(args);
      }
    }
  };

  wrap({ create: unknownDocument }, (original, args, req, doc) => {
    const record = recordWrite(req, doc, false);

    return original(args).then((created) => {
      record.doc = documentKey(
        args.collection,
        (created as null | { id?: unknown })?.id,
      );

      return created;
    });
  });

  wrap(DOCUMENT_WRITES, (original, args, req, doc) => {
    recordWrite(req, doc, false);

    return original(args);
  });

  wrap(VERSION_WRITES, (original, args, req, doc) => {
    recordWrite(req, doc, true);

    return original(args);
  });

  wrap(VERSION_READS, (original, args, req, doc) => {
    recordRead(req, doc);

    return original(args);
  });

  return {
    lastWrite(req) {
      const token = getToken(req);
      const own = ownRecord(token);

      return own?.known
        ? { known: true, nested: own.nested, state: own.state }
        : { known: false, state: token.state };
    },
    forget(state) {
      const record = writeContext.getStore() as WriteRecord | undefined;

      if (state && record?.state === state) {
        writeContext.enterWith(undefined);
      }
    },
  };
}

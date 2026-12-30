import type {
  CollectionBeforeChangeHook,
  DatabaseAdapter,
  Payload,
  PayloadRequest,
  Where,
} from "payload";

import type {
  TransactionId,
  Transactions,
  TransactionState,
} from "./transactions.js";

import { REQUEST_TOKEN, writeContext } from "./registry.js";

export type LastWrite = {
  /** True when the current flow wrote. Otherwise `state` belongs to the last write of any flow of the request. */
  known: boolean;
  /** The transaction of that write. Undefined when it ran outside any transaction, or when nothing was written. */
  state: TransactionState | undefined;
  /** The transaction that the flow itself began after that write. */
  begun?: TransactionState | undefined;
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
  /**
   * The document that was written and whose version the same save writes next. Undefined after that version, so that a
   * hook that saves the document again has its own result. Also undefined without a known ID.
   */
  doc: string | undefined;
  /**
   * The write that a function below this flow makes next for it: the document whose versions the flow has read, or the
   * collection of a new user. Such a write changes the record in place, because only the object reaches the hooks.
   */
  expected: string | undefined;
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

/**
 * The methods that read versions, with the document whose version the save writes next. Undefined for every other read:
 * Payload narrows the versions further when it reads the latest one at the start of an operation.
 */
const VERSION_READS = {
  findGlobalVersions: ({ global, where }) =>
    where ? undefined : globalKey(global),
  findVersions: ({ collection, where }) =>
    documentKey(collection, parentOf(where)),
  queryDrafts: unknownDocument,
} satisfies Partial<Record<keyof DatabaseAdapter, GetDocument>>;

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

const ownRecord = (token: RequestToken): WriteRecord | undefined => {
  const record = writeContext.getStore() as WriteRecord | undefined;

  return record?.token === token ? record : undefined;
};

/** Tells the current flow that a function below it makes this write. What the flow wrote before stays known. */
const expectWrite = (req: Partial<PayloadRequest>, expected: string): void => {
  const token = getToken(req);

  writeContext.enterWith({
    doc: undefined,
    known: false,
    state: undefined,
    token,
    ...ownRecord(token),
    expected,
  } satisfies WriteRecord);
};

/**
 * Tells the current flow that a new operation starts here, so a version that it writes is not the one of the document
 * that the flow above it wrote. What that flow wrote stays known.
 */
const startOperation = (req: Partial<PayloadRequest>): void => {
  const own = ownRecord(getToken(req));

  if (own) {
    // A copy, because the flow above shares the record.
    writeContext.enterWith({ ...own, doc: undefined } satisfies WriteRecord);
  }
};

const newUserKey = (collection: string): string => `user:${collection}`;

const expectNewUser: CollectionBeforeChangeHook = ({
  collection,
  operation,
  req,
}) => {
  if (operation === "create") {
    expectWrite(req, newUserKey(collection.slug));
  }
};

/**
 * Adds a hook to each auth collection. Payload writes a new user one function deeper than any other document, but it
 * runs this hook in the function that later runs the hooks of that user.
 *
 * It changes the final config and not the incoming one, which does not have the default `users` collection yet.
 */
export function trackNewUsers(payload: Payload): void {
  // A stub in a test can leave the collections out.
  const collections = payload.collections as
    Payload["collections"] | undefined;

  for (const { config } of Object.values(collections ?? {})) {
    // The type says that each collection has it.
    const { auth } = config as { auth?: unknown };

    if (auth && !config.hooks.beforeChange.includes(expectNewUser)) {
      config.hooks.beforeChange = [...config.hooks.beforeChange, expectNewUser];
    }
  }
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
  /**
   * Records a write with `req`. `expected` is set for a write that can happen below the flow that it belongs to: the
   * document of a version, or the collection of a new user.
   */
  const recordWrite = (
    req: Partial<PayloadRequest>,
    doc: string | undefined,
    expected?: string,
  ): WriteRecord => {
    const token = getToken(req);
    const own = ownRecord(token);
    // The flow wrote this document and now writes its version. The document decides, also when a sibling ended or began
    // a transaction between the two. An operation that began its own transaction is a new save of the document.
    const isVersionOfOwn =
      expected !== undefined && own?.doc === expected && !own.begun;
    const isExpected =
      !isVersionOfOwn && expected !== undefined && own?.expected === expected;

    if (isVersionOfOwn) {
      // The save of the document ends here. A later version of it belongs to another save.
      own.doc = undefined;
      own.expected = undefined;
    }

    const write = {
      begun: undefined,
      doc,
      expected: undefined,
      known: false,
      state: undefined,
      token,
    } satisfies WriteRecord;
    const record: WriteRecord =
      own && isExpected ? Object.assign(own, write) : write;

    if (!isExpected && !isVersionOfOwn) {
      writeContext.enterWith(record);
    }

    // The adapter waits for the ID in the same way, right after this. So the state is the one that its write gets, also
    // when the transaction is still beginning or ends in this turn.
    Promise.resolve(req.transactionID).then(
      (id: TransactionId | null | undefined) => {
        record.known = true;
        record.state = id ? transactions.joined(id) : undefined;
        token.state = record.state;

        if (record.state) {
          record.state.written = true;
        }
      },
      // The write rejects with this error too.
      () => {},
    );

    return record;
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
    const record = recordWrite(req, doc, newUserKey(args.collection ?? ""));

    return original(args).then((created) => {
      record.doc = documentKey(
        args.collection,
        (created as null | { id?: unknown })?.id,
      );

      return created;
    });
  });

  wrap(DOCUMENT_WRITES, (original, args, req, doc) => {
    recordWrite(req, doc);

    return original(args);
  });

  wrap(VERSION_WRITES, (original, args, req, doc) => {
    recordWrite(req, undefined, doc);

    return original(args);
  });

  wrap(VERSION_READS, (original, args, req, doc) => {
    if (doc) {
      expectWrite(req, doc);
    } else {
      startOperation(req);
    }

    return original(args);
  });

  if (typeof db.beginTransaction === "function") {
    const beginTransaction = db.beginTransaction.bind(db);
    db.beginTransaction = (options) => {
      const begun = beginTransaction(options);
      const own = writeContext.getStore() as WriteRecord | undefined;

      if (own) {
        // A copy, so that a flow above this one, which shares the record, has not begun anything.
        const record: WriteRecord = { ...own, begun: undefined };
        writeContext.enterWith(record);
        begun.then(
          (id) => {
            record.begun = id ? transactions.joined(id) : undefined;
          },
          () => {},
        );
      }

      return begun;
    };
  }

  return {
    lastWrite(req) {
      const token = getToken(req);
      const own = ownRecord(token);

      return own?.known
        ? { begun: own.begun, known: true, state: own.state }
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

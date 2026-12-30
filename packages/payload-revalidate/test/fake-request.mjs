import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";

/** The part of a Payload request that the hooks read. The database answers that nothing is stored. */
export function makeReq(overrides = {}) {
  return {
    transactionID: undefined,
    context: {},
    payload: {
      config: { localization: false },
      db: {
        findOne: async () => null,
        findGlobal: async () => null,
      },
    },
    ...overrides,
  };
}

/** A Payload instance with `afterCommitPlugin()` on an adapter whose transactions are only their IDs. */
export async function makeCommitAwarePayload() {
  const payload = {
    config: { localization: false },
    db: {
      findOne: async () => null,
      findGlobal: async () => null,
      commitTransaction: async () => {},
      rollbackTransaction: async () => {},
    },
  };

  await afterCommitPlugin()({}).onInit(payload);

  return payload;
}

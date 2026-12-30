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

export interface CMSClientTransportRequest {
  readonly init: RequestInit
  /**
   * Set when `source` is `"operation"`. Runs `callback` once when the call has ended, its body
   * included, or at once when it has ended already. A callback that throws fails a call
   * that succeeded; a call that failed keeps its own error.
   */
  readonly onSettled?: (callback: () => void) => void
  readonly operation?: {
    readonly name: string
    readonly path: string
  }
  readonly source: "operation" | "payload"
  readonly url: string
}

export type CMSClientTransport = (
  request: CMSClientTransportRequest
) => Promise<Response>;

export interface CMSClientPlugin {
  readonly name: string
  wrapTransport(next: CMSClientTransport): CMSClientTransport
}

import type {
  PayloadTypes,
  PayloadTypesShape
} from "payload";

import { PayloadSDK } from "@payloadcms/sdk";

import type { CMSOperationsTree } from "../contract/types.js";
import type { CMSClientTransport } from "../transport/types.js";
import type {
  CMSClient,
  CMSClientOptions
} from "./types.js";

import { buildOperationsClient } from "../client/build-operations-client.js";
import { createHeaders } from "../client/headers.js";
import { assertAndNormalizeBaseURL } from "../client/url.js";
import { composeClientPlugins } from "../transport/compose-plugins.js";
import { createFetchTransport } from "../transport/fetch-transport.js";

export function createCMSClient<
  TPayloadConfig extends PayloadTypesShape = PayloadTypes,
  const TOperations extends CMSOperationsTree = CMSOperationsTree
> (options: CMSClientOptions<TOperations>): CMSClient<TPayloadConfig, TOperations> {
  const baseURL = assertAndNormalizeBaseURL(options.payload.baseURL);
  const terminal = createFetchTransport(options.payload.fetch);
  const transport = composeClientPlugins(
    terminal, options.plugins ?? []
  );
  const sdkFetch = createPayloadFetchAdapter(transport);
  const payload = new PlainHeadersPayloadSDK<TPayloadConfig>({
    baseInit: options.payload.baseInit,
    baseURL,
    fetch: sdkFetch,
  });
  const operations = buildOperationsClient(
    options.operations, {
      baseInit: options.payload.baseInit,
      basePath: options.basePath,
      baseURL,
      transport,
    }
  );

  return Object.freeze({
    operations,
    payload,
  });
}

/**
 * The SDK spreads the headers of `baseInit` and of the call into one object. That drops a `Headers`
 * instance or an entry list, and joins two values when the letter case of a name differs. Plain
 * objects with lower-case names merge as they should.
 */
class PlainHeadersPayloadSDK<TPayloadConfig extends PayloadTypesShape> extends PayloadSDK<TPayloadConfig> {
  override request (options: Parameters<PayloadSDK<TPayloadConfig>["request"]>[0]): Promise<Response> {
    const sdk = new PayloadSDK<TPayloadConfig>({
      baseInit: {
        ...this.baseInit,
        headers: toPlainHeaders(this.baseInit.headers),
      },
      baseURL: this.baseURL,
      fetch: this.fetch,
    });

    return sdk.request({
      ...options,
      init: {
        ...options.init,
        headers: toPlainHeaders(options.init?.headers),
      },
    });
  }
}

function toPlainHeaders (headers: RequestInit["headers"]): Record<string, string> {
  return Object.fromEntries(createHeaders(headers));
}

export function createPayloadFetchAdapter (transport: CMSClientTransport): typeof fetch {
  return (
    input, init
  ) => {
    let url: string;
    let requestInit: RequestInit;

    if (typeof input === "string") {
      url = input;
      requestInit = init ?? {};
    } else if (input instanceof URL) {
      url = input.href;
      requestInit = init ?? {};
    } else {
      url = input.url;
      requestInit = {
        ...initOfRequest(input),
        ...init,
      };
    }

    return transport({
      init: requestInit,
      source: "payload",
      url,
    });
  };
}

function initOfRequest (request: Request): RequestInit {
  // The `RequestInit` of the Node types misses some of these, so this is not an object literal of it.
  const init = {
    body: request.body,
    cache: request.cache,
    credentials: request.credentials,
    headers: request.headers,
    integrity: request.integrity,
    method: request.method,
    redirect: request.redirect,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    signal: request.signal,
    // `fetch` refuses this mode in an init.
    ...request.mode === "navigate" ? {} : { mode: request.mode, },
    // The body is a stream here: `fetch` needs `duplex` for it, and refuses `keepalive`.
    ...request.body === null ? { keepalive: request.keepalive, } : { duplex: "half" as const, },
  };

  return init;
}

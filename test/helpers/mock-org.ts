import path from 'node:path';
import { Duplex } from 'node:stream';
import { createRequire } from 'node:module';
import { MetadataApi } from '@jsforce/jsforce-node/lib/api/metadata.js';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { Org } from '@salesforce/core';
import SfProject from '../../src/helpers/sf-project.js';
import Utils from '../../src/helpers/utils.js';
import SfConnection from '../../src/helpers/sf-connection.js';

/**
 * A TestContext that also clears @salesforce/core's cached encryption key after each test.
 * TestContext stubs the keychain with a fake key, and @salesforce/core caches the key (and its crypto version)
 * process-wide. Without this reset the fake key leaks into later tests that read a real org auth file and they
 * fail with AuthDecryptError.
 * Use this instead of `new TestContext()`.
 */
export class MockTestContext extends TestContext {
  public restore(): void {
    super.restore();
    // These are not exported by @salesforce/core, so load them by absolute path (this bypasses the exports map).
    // Verified against @salesforce/core 9.8.3 (lib/util/cache.js exports Cache; lib/crypto/crypto.js exports Crypto).
    // If a core upgrade moves them this throws a clear error instead of an obscure TypeError.
    const require = createRequire(import.meta.url);
    const coreLib = path.dirname(require.resolve('@salesforce/core'));
    try {
      require(path.join(coreLib, 'util', 'cache.js')).Cache.instance().clear();
      require(path.join(coreLib, 'crypto', 'crypto.js')).Crypto.unsetCryptoVersion();
    } catch (err) {
      throw new Error(
        `MockTestContext.restore: @salesforce/core internals (util/cache.js, crypto/crypto.js) moved or changed ` +
          `(verified with 9.8.3): ${(err as Error).message}`,
        { cause: err }
      );
    }
    // A test that forgot to stub SfProject.default() must not poison later tests with a cached instance
    (SfProject as unknown as { defaultInstance?: SfProject }).defaultInstance = undefined;
  }
}

export const API_VERSION = '60.0';

export type QueryRecords = any[] | ((soql: string) => any[]);

export type QueryOptions = {
  tooling?: boolean;
  /** Return the records in pages of this size (nextRecordsUrl / queryMore), like the real API does */
  pageSize?: number;
}

type QueryRoute = {
  pattern: RegExp;
  records: QueryRecords;
  tooling: boolean;
  pageSize?: number;
}

/**
 * Fakes a Salesforce org for unit tests.
 * SOQL (Connection.request) is answered by onQuery routes.
 * Raw connection requests (sobject update/destroy, blobs, tooling) and SfConnection.fetch (multipart) are answered by onRequest routes.
 * Metadata API calls are answered by stubMetadata.
 * Requests without a matching route throw with the SOQL / URL in the message.
 */
export class MockOrg {
  public readonly testData = new MockTestOrgData();
  public readonly soql: string[] = [];
  /** Locators of the queryMore (nextRecordsUrl) requests seen by the mock */
  public readonly queryMoreLocators: string[] = [];
  /** Names of the sobjects passed to Connection.describe (see onDescribe) */
  public readonly describeCalls: string[] = [];

  /** Raw connection requests (e.g. sobject insert) seen by the mock, for assertions */
  public readonly connectionRequests: any[] = [];

  private queryRoutes: QueryRoute[] = [];
  private requestRoutes: Array<{ pattern: RegExp; method?: string; handler: (request: any) => any }> = [];
  private describeRoutes = new Map<string, any>();
  /** Pages still to be served by queryMore, by query locator */
  private pendingPages = new Map<string, { records: any[]; totalSize: number; pageSize: number }>();
  private nextLocator = 0;

  public constructor(private readonly $$: MockTestContext) {}

  public get instanceUrl(): string {
    return this.testData.instanceUrl;
  }

  public get baseUrl(): string {
    return `${this.instanceUrl}/services/data/v${API_VERSION}`;
  }

  // jsforce's request() returns a StreamPromise: give the fake promise a stream() of the same result.
  // Like jsforce's (duplexify) stream, it is a Duplex whose writable side never ends - waiting for the whole
  // stream to finish hangs on a real org, and must hang here too.
  private static withStream(promise: Promise<any>): Promise<any> {
    const toChunk = (value: any): Buffer | string =>
      Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value ?? '');
    return Object.assign(promise, {
      stream: (): Duplex => {
        const stream = new Duplex({
          read(): void {},
          write(_chunk, _encoding, callback): void {
            callback();
          },
        });
        promise.then(
          (value) => {
            stream.push(toChunk(value));
            stream.push(null);
          },
          // the promise carries the error - the stream just ends
          () => stream.push(null)
        );
        return stream;
      },
    });
  }

  /** Stubs auth, connection requests, multipart fetch and sleep. Returns the Org. */
  public async init(): Promise<Org> {
    // @salesforce/core 9 queries Organization (determineOrg) whenever the auth file has no namespacePrefix.
    // A real, already-identified org without a namespace stores null, so do the same to skip that query.
    const getConfig = this.testData.getConfig.bind(this.testData);
    this.testData.getConfig = async () => ({ ...(await getConfig()), namespacePrefix: null });
    await this.$$.stubAuths(this.testData);

    this.$$.fakeConnectionRequest = (request: any): Promise<any> =>
      MockOrg.withStream(this.handleConnectionRequest(request));
    this.$$.SANDBOX.stub(SfConnection, 'fetch').callsFake((input, init) => this.handleFetch(input, init));
    this.$$.SANDBOX.stub(Utils, 'sleep').resolves();

    return Org.create({ aliasOrUsername: this.testData.username });
  }

  /** Answer SOQL whose text matches the regex. Records may be a function of the SOQL. */
  public onQuery(pattern: RegExp, records: QueryRecords, options: QueryOptions = {}): this {
    this.queryRoutes.push({ pattern, records, tooling: options.tooling ?? false, pageSize: options.pageSize });
    return this;
  }

  /** Answer Connection.describe(objectName). The result may be a function of the name; an Error result is rejected. */
  public onDescribe(objectName: string, result: any): this {
    this.describeRoutes.set(objectName, result);
    return this;
  }

  /**
   * Answer a raw connection request (e.g. sobject insert/update/destroy, a blob) whose URL matches. Routes added first win.
   * The handler gets the jsforce request ({method, url, headers, body}); a thrown error rejects the request.
   * request(...).stream() yields the handler result (Buffers and strings as-is, anything else as JSON).
   * SfConnection.fetch (multipart upload) uses these routes too; there the handler gets {method, url, headers, body: FormData}
   * and may return a Response (anything else becomes a 201 JSON response).
   */
  public onRequest(method: string | undefined, pattern: RegExp, handler: (request: any) => any): this {
    this.requestRoutes.push({ method, pattern, handler });
    return this;
  }

  /** Stub a MetadataApi method (describe, list, read, ...). A function result is called for each request (with the call arguments). */
  public stubMetadata(method: string, result: any): this {
    this.$$.SANDBOX.stub(MetadataApi.prototype, method as any).callsFake((...args: unknown[]) =>
      Promise.resolve(typeof result === 'function' ? (result as (...a: unknown[]) => any)(...args) : result)
    );
    return this;
  }

  private async handleFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    const route = this.requestRoutes.find((r) => (!r.method || r.method === method) && r.pattern.test(url));
    if (!route) {
      throw new Error(`MockOrg: unmocked fetch: ${method} ${url}`);
    }
    const request = { method, url, headers: init?.headers, body: init?.body };
    this.connectionRequests.push(request);
    const result = await route.handler(request);
    return result instanceof Response ? result : new Response(JSON.stringify(result ?? {}), { status: 201 });
  }

  private queryMore(locator: string, isTooling: boolean): Promise<any> {
    this.queryMoreLocators.push(locator);
    const pending = this.pendingPages.get(locator);
    if (!pending) {
      return Promise.reject(new Error(`MockOrg: unknown query locator: ${locator}`));
    }
    this.pendingPages.delete(locator);
    return Promise.resolve(this.queryPage(pending.records, pending.pageSize, pending.totalSize, isTooling));
  }

  /** The next page of `remaining` records, with a nextRecordsUrl when there are more */
  private queryPage(remaining: any[], pageSize: number, totalSize: number, isTooling: boolean): any {
    const page = remaining.slice(0, pageSize);
    const rest = remaining.slice(pageSize);
    if (rest.length === 0) {
      return { done: true, totalSize, records: page };
    }
    const locator = `01gMOCK${this.nextLocator++}-${pageSize}`;
    this.pendingPages.set(locator, { records: rest, totalSize, pageSize });
    const nextRecordsUrl = `/services/data/v${API_VERSION}/${isTooling ? 'tooling/' : ''}query/${locator}`;
    return { done: false, totalSize, nextRecordsUrl, records: page };
  }

  private handleConnectionRequest(request: any): Promise<any> {
    const url = new URL((typeof request === 'string' ? request : request.url) as string);
    const soql = url.searchParams.get('q');
    // queryMore: the locator of a nextRecordsUrl handed out earlier
    // (not a Bulk API 2.0 query job: .../jobs/query/<id>)
    const moreMatch = url.pathname.match(/(?<!\/jobs)\/query(?:All)?\/([^/?]+)$/);
    if (!soql && moreMatch) {
      return this.queryMore(moreMatch[1], url.pathname.includes('/tooling/'));
    }
    if (soql && /\/(tooling\/)?(query|queryAll)\/?$/.test(url.pathname)) {
      this.soql.push(soql);
      const isTooling = url.pathname.includes('/tooling/');
      const route = this.queryRoutes.find((r) => r.tooling === isTooling && r.pattern.test(soql));
      if (!route) {
        return Promise.reject(new Error(`MockOrg: unmocked ${isTooling ? 'tooling ' : ''}SOQL: ${soql}`));
      }
      const records = typeof route.records === 'function' ? route.records(soql) : route.records;
      if (route.pageSize && records.length > route.pageSize) {
        return Promise.resolve(this.queryPage(records, route.pageSize, records.length, isTooling));
      }
      return Promise.resolve({ done: true, totalSize: records.length, records });
    }
    const describeMatch = url.pathname.match(/\/sobjects\/([^/]+)\/describe\/?$/);
    if (describeMatch) {
      const name = decodeURIComponent(describeMatch[1]);
      this.describeCalls.push(name);
      if (!this.describeRoutes.has(name)) {
        return Promise.reject(new Error(`MockOrg: unmocked describe: ${name}`));
      }
      const result = this.describeRoutes.get(name);
      if (result instanceof Error) {
        return Promise.reject(result);
      }
      return Promise.resolve(typeof result === 'function' ? (result as (n: string) => any)(name) : result);
    }
    const reqMethod = typeof request === 'string' ? 'GET' : ((request.method as string) ?? 'GET');
    const reqRoute = this.requestRoutes.find(
      (r) => (!r.method || r.method === reqMethod) && r.pattern.test(url.toString())
    );
    if (reqRoute) {
      this.connectionRequests.push(request);
      try {
        return Promise.resolve(reqRoute.handler(request));
      } catch (err) {
        return Promise.reject(err as Error);
      }
    }
    // org.refreshAuth
    if (/^\/services\/data(\/v[\d.]+)?\/?$/.test(url.pathname)) {
      return Promise.resolve([{ version: API_VERSION }]);
    }
    return Promise.reject(new Error(`MockOrg: unmocked connection request: ${url.toString()}`));
  }
}

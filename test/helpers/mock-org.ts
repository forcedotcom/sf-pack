import path from 'node:path';
import { createRequire } from 'node:module';
import { MetadataApi } from '@jsforce/jsforce-node/lib/api/metadata.js';
import { MockTestOrgData, TestContext } from '@salesforce/core/testSetup';
import { Org } from '@salesforce/core';
import Utils, { HttpResponse, RestAction } from '../../src/helpers/utils.js';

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
    // These are not exported by @salesforce/core, so load them by absolute path (this bypasses the exports map)
    const require = createRequire(import.meta.url);
    const coreLib = path.dirname(require.resolve('@salesforce/core'));
    /* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
    (require(path.join(coreLib, 'util', 'cache.js'))).Cache.instance().clear();
    (require(path.join(coreLib, 'crypto', 'crypto.js'))).Crypto.unsetCryptoVersion();
    /* eslint-enable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
  }
}

export const API_VERSION = '60.0';

export type QueryRecords = any[] | ((soql: string) => any[]);
export type RestBody = unknown;

export type QueryOptions = {
  tooling?: boolean;
}

export type RestOptions = {
  code?: number;
  isError?: boolean;
  contentType?: string;
  headers?: Record<string, string>;
}

export type RestCall = {
  action: RestAction;
  url: string;
  data: any;
  headers: any;
}

type QueryRoute = {
  pattern: RegExp;
  records: QueryRecords;
  tooling: boolean;
}

type RestRoute = {
  action?: RestAction;
  pattern: RegExp;
  body: RestBody;
  options: RestOptions;
}

/**
 * Fakes a Salesforce org for unit tests.
 * SOQL (Connection.request) is answered by onQuery routes.
 * REST calls (Utils.httpTransport) are answered by onRest routes.
 * Metadata API calls are answered by stubMetadata.
 * Requests without a matching route throw with the SOQL / URL in the message.
 */
export class MockOrg {
  public readonly testData = new MockTestOrgData();
  public readonly soql: string[] = [];
  public readonly restCalls: RestCall[] = [];

  private queryRoutes: QueryRoute[] = [];
  private restRoutes: RestRoute[] = [];

  public constructor(private readonly $$: MockTestContext) {}

  public get instanceUrl(): string {
    return this.testData.instanceUrl;
  }

  public get baseUrl(): string {
    return `${this.instanceUrl}/services/data/v${API_VERSION}`;
  }

  private static toHttpResponse(body: any, options: RestOptions): HttpResponse {
    const statusCode = options.code ?? (options.isError ? 400 : body === undefined ? 204 : 200);
    let contentType = options.contentType;
    let payload: Buffer | undefined;
    if (Buffer.isBuffer(body)) {
      contentType ??= 'application/octet-stream';
      payload = body;
    } else if (typeof body === 'string') {
      contentType ??= 'text/plain';
      payload = Buffer.from(body);
    } else if (body !== undefined) {
      contentType ??= 'application/json';
      payload = Buffer.from(JSON.stringify(body));
    }
    const headers: Record<string, string> = {
      ...(contentType ? { 'content-type': contentType } : {}),
      ...options.headers,
    };
    const isError = options.isError ?? statusCode >= 300;
    if (isError) {
      return { statusCode, headers, errorMessage: payload ? payload.toString('utf8') : `status ${statusCode}` };
    }
    return { statusCode, headers, body: statusCode === 204 ? undefined : payload };
  }

  /** Stubs auth, connection requests, HTTP and sleep. Returns the Org. */
  public async init(): Promise<Org> {
    await this.$$.stubAuths(this.testData);

    this.$$.fakeConnectionRequest = (request: any): Promise<any> => this.handleConnectionRequest(request);
    this.$$.SANDBOX.stub(Utils, 'httpTransport').callsFake((action, url, data, headers) =>
      this.handleRest(action, url, data, headers)
    );
    this.$$.SANDBOX.stub(Utils, 'sleep').resolves();

    return Org.create({ aliasOrUsername: this.testData.username });
  }

  /** Answer SOQL whose text matches the regex. Records may be a function of the SOQL. */
  public onQuery(pattern: RegExp, records: QueryRecords, options: QueryOptions = {}): this {
    this.queryRoutes.push({ pattern, records, tooling: options.tooling ?? false });
    return this;
  }

  /**
   * Answer REST calls whose URL matches the regex (and action, if given). Routes added first win.
   * Objects become JSON, strings become text/plain, Buffers become application/octet-stream.
   * A code >= 300 or isError makes an error response whose message is the stringified body.
   */
  public onRest(action: RestAction | undefined, pattern: RegExp, body: RestBody, options: RestOptions = {}): this {
    this.restRoutes.push({ action, pattern, body, options });
    return this;
  }

  /** Stub a MetadataApi method (describe, list, read, ...). A function result is called for each request. */
  public stubMetadata(method: string, result: any): this {
    this.$$.SANDBOX.stub(MetadataApi.prototype, method as any).callsFake(() =>
      Promise.resolve(typeof result === 'function' ? (result as () => any)() : result)
    );
    return this;
  }

  private handleConnectionRequest(request: any): Promise<any> {
    const url = new URL((typeof request === 'string' ? request : request.url) as string);
    const soql = url.searchParams.get('q');
    if (soql && /\/(tooling\/)?(query|queryAll)\/?$/.test(url.pathname)) {
      this.soql.push(soql);
      const isTooling = url.pathname.includes('/tooling/');
      const route = this.queryRoutes.find((r) => r.tooling === isTooling && r.pattern.test(soql));
      if (!route) {
        return Promise.reject(new Error(`MockOrg: unmocked ${isTooling ? 'tooling ' : ''}SOQL: ${soql}`));
      }
      const records = typeof route.records === 'function' ? route.records(soql) : route.records;
      return Promise.resolve({ done: true, totalSize: records.length, records });
    }
    // org.refreshAuth
    if (/^\/services\/data(\/v[\d.]+)?\/?$/.test(url.pathname)) {
      return Promise.resolve([{ version: API_VERSION }]);
    }
    return Promise.reject(new Error(`MockOrg: unmocked connection request: ${url.toString()}`));
  }

  private handleRest(action: RestAction, url: string, data: any, headers: any): Promise<HttpResponse> {
    this.restCalls.push({ action, url, data, headers });
    const route = this.restRoutes.find((r) => (!r.action || r.action === action) && r.pattern.test(url));
    if (route) {
      const body =
        typeof route.body === 'function' ? (route.body as (u: string, d: any) => any)(url, data) : route.body;
      return Promise.resolve(MockOrg.toHttpResponse(body, route.options));
    }
    if (action === RestAction.GET && url === `${this.instanceUrl}/services/data`) {
      return Promise.resolve(MockOrg.toHttpResponse([{ version: API_VERSION }], {}));
    }
    return Promise.reject(new Error(`MockOrg: unmocked REST ${action} ${url}`));
  }
}

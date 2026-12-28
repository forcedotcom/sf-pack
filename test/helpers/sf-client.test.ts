import fs from 'node:fs';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import FormData from 'form-data';
import { SfClient, ApiKind } from '../../src/helpers/sf-client.js';
import Utils, { RestAction } from '../../src/helpers/utils.js';
import { SfTasks } from '../../src/helpers/sf-tasks.js';
import Setup from '../helpers/setup.js';
import { MockOrg, MockTestContext, API_VERSION } from './mock-org.js';

const unknownId = '00000000001';
const NOT_FOUND = '(404) "Not Found"';

enum ApiTestKind {
  DEFAULT = 'Account',
  USER = 'User',
  TOOLING = 'ApexCodeCoverageAggregate',
  UNKNOWN = 'Bogus',
  FILE = 'ContentVersion',
}

// Fixed fixture records (realistic 18 char Ids)
const accounts = [
  { Id: '001000000000001AAA', Name: 'Acme', Description: 'First' },
  { Id: '001000000000002AAA', Name: 'Globex', Description: 'Second' },
  { Id: '001000000000003AAA', Name: 'Initech', Description: 'Third' },
];
const toolingRecords = [{ Id: '715000000000001AAA' }, { Id: '715000000000002AAA' }];
const fileIds = ['068000000000001AAA', '068000000000002AAA'];
const accountIds = accounts.map((a) => a.Id);
const toolingIds = toolingRecords.map((r) => r.Id);

const escapeRegex = (s: string): RegExp => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
// The last path segment of a URL (the record Id for sobjects URLs)
const idFromUrl = (url: string): string => url.split('/').filter(Boolean).pop()!;

// Runs fn and returns the thrown error (fails the test if nothing is thrown)
const getError = async (fn: () => Promise<unknown>): Promise<Error> => {
  try {
    await fn();
  } catch (err) {
    return err as Error;
  }
  return expect.fail('Expected an error to be thrown');
};

const drain = async <T>(gen: AsyncGenerator<T, void, void>): Promise<T[]> => {
  const results: T[] = [];
  for await (const result of gen) {
    results.push(result);
  }
  return results;
};

const readStream = (stream: NodeJS.ReadableStream): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);
    stream.resume();
    setTimeout(() => reject(new Error('readStream timed out')), 5000).unref();
  });

describe('Sf Client Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;
  let sfClient: SfClient;

  // Calls to the mocked REST endpoint, minus the API version lookup
  const apiCalls = (): MockOrg['restCalls'] =>
    mockOrg.restCalls.filter((c) => c.url !== `${mockOrg.instanceUrl}/services/data`);
  const expectAuth = (headers: any): void => {
    expect(headers.Authorization).to.equal(`Bearer ${mockOrg.testData.accessToken}`);
  };
  const mockAccountGet = (): void => {
    mockOrg.onRest(RestAction.GET, /\/sobjects\/Account\/\w+\/$/, (url: string) =>
      accounts.find((a) => a.Id === idFromUrl(url))
    );
  };

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
    sfClient = new SfClient(org);
  });

  describe('Rest Client Tests', () => {
    describe('do Tests', () => {
      it('Can Handle Nulls', async () => {
        const err = await getError(() => Promise.resolve(new SfClient(null as unknown as Org)));
        expect(err.message).to.equal('org is required');
      });
      it('Can set API Version', async () => {
        sfClient.setApiVersion(55.5);
        expect(await sfClient.getBaseUri()).to.equal(`${mockOrg.instanceUrl}/services/data/v55.5/`);
        // No version lookup is needed once the version is set
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it('Can get base and sobject URIs', async () => {
        expect(await sfClient.getBaseUri()).to.equal(`${mockOrg.baseUrl}/`);
        expect(await sfClient.getBaseUri(ApiKind.TOOLING)).to.equal(`${mockOrg.baseUrl}/tooling/`);
        expect(await sfClient.getUri()).to.equal(`${mockOrg.baseUrl}/sobjects/`);
        expect(await sfClient.getUri('Account')).to.equal(`${mockOrg.baseUrl}/sobjects/Account/`);
        expect(await sfClient.getUri('Account', accountIds[0])).to.equal(
          `${mockOrg.baseUrl}/sobjects/Account/${accountIds[0]}/`
        );
        expect(await sfClient.getUri('ContentVersion.VersionData', fileIds[0])).to.equal(
          `${mockOrg.baseUrl}/sobjects/ContentVersion/${fileIds[0]}/VersionData/`
        );
      });
      it('Can build auth headers', async () => {
        expect(sfClient.getHeaders()).to.be.null;
        await sfClient.initialize();
        const headers = sfClient.getHeaders();
        expectAuth(headers);
        expect(headers.Host).to.equal(mockOrg.instanceUrl.split('//')[1]);
      });
      it('Can Handle missing access token', async () => {
        $$.SANDBOX.stub(SfTasks, 'getOrgInfo').resolves({ instanceUrl: mockOrg.instanceUrl });
        const err = await getError(() => sfClient.initialize());
        expect(err.message).to.equal('unable to read the access token for org');
        expect(sfClient.getHeaders()).to.be.null;
      });
      it('Can GET Scehma', async () => {
        const sobjects = [{ name: 'Account' }, { name: 'Contact' }, { name: 'Lead' }];
        mockOrg.onRest(RestAction.GET, /\/v[\d.]+\/sobjects\/$/, { encoding: 'UTF-8', sobjects });
        const results = await drain(sfClient.getMetadataSchemas());
        expect(results.map((r) => r.name)).to.deep.equal(['Account', 'Contact', 'Lead']);

        const calls = apiCalls();
        expect(calls).to.have.length(1);
        expect(calls[0].action).to.equal(RestAction.GET);
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/`);
        expectAuth(calls[0].headers);
      });
      it('Can Handle GET Scehma errors', async () => {
        mockOrg.onRest(RestAction.GET, /\/sobjects\/$/, 'Forbidden', { code: 403 });
        const err = await getError(() => drain(sfClient.getMetadataSchemas()));
        expect(err.message).to.contain('(403) "Forbidden"');
      });
      it('Can GET Max API', async () => {
        const result = await sfClient.getMaxApiVersion();
        expect(result).to.equal(API_VERSION);
        expect(apiCalls()).to.have.length(0);
        expect(mockOrg.restCalls).to.have.length(1);
        expect(mockOrg.restCalls[0].url).to.equal(`${mockOrg.instanceUrl}/services/data`);
        expectAuth(mockOrg.restCalls[0].headers);
      });
      it('Can GET Max API (last version wins)', async () => {
        mockOrg.onRest(RestAction.GET, /\/services\/data$/, [
          { version: '58.0' },
          { version: '59.0' },
          { version: '61.0' },
        ]);
        expect(await sfClient.getMaxApiVersion()).to.equal('61.0');
        expect(await sfClient.getBaseUri()).to.equal(`${mockOrg.instanceUrl}/services/data/v61.0/`);
      });
      it('Can GET Default Scehma Handle Nulls', async () => {
        const err = await getError(() => sfClient.getMetadataSchema(null as unknown as string));
        expect(err.message).to.equal('metadataType parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it(`Can Get ${ApiTestKind.DEFAULT.toString()} Schema`, async () => {
        const metaDataType = ApiTestKind.DEFAULT.toString();
        mockOrg.onRest(RestAction.GET, /\/sobjects\/Account\/$/, {
          objectDescribe: { name: 'Account', label: 'Account' },
          recentItems: [],
        });
        const result = (await sfClient.getMetadataSchema(metaDataType)).getContent();
        expect(result.objectDescribe.name).to.equal(metaDataType);

        const calls = apiCalls();
        expect(calls).to.have.length(1);
        expect(calls[0].action).to.equal(RestAction.GET);
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/Account/`);
        expectAuth(calls[0].headers);
      });
      it('Can GET Schemas honor the apiKind', async () => {
        const sobjects = [{ name: 'ApexClass' }, { name: 'ApexTrigger' }];
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/$/, { sobjects });
        const results = await drain(sfClient.getMetadataSchemas(ApiKind.TOOLING));
        expect(results.map((r) => r.name)).to.deep.equal(['ApexClass', 'ApexTrigger']);
        expect(apiCalls()).to.have.length(1);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/tooling/sobjects/`);
      });
      it('Can GET Tooling Scehma', async () => {
        const metaDataType = ApiTestKind.TOOLING.toString();
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/ApexCodeCoverageAggregate\/$/, {
          objectDescribe: { name: metaDataType },
        });
        const result = (await sfClient.getMetadataSchema(metaDataType, ApiKind.TOOLING)).getContent();
        expect(result.objectDescribe.name).to.equal(metaDataType);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/tooling/sobjects/${metaDataType}/`);
      });
      it('Can getById Handle Nulls', async () => {
        let err = await getError(() => sfClient.getById(null as unknown as string, null as unknown as string));
        expect(err.message).to.equal('metadataType parameter is required.');
        err = await getError(() => sfClient.getById(ApiTestKind.TOOLING.toString(), null as unknown as string));
        expect(err.message).to.equal('id parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it('Can getByIds Handle Nulls', async () => {
        let err = await getError(() => drain(sfClient.getByIds(null as unknown as string, null as unknown as string[])));
        expect(err.message).to.equal('metadataType parameter is required.');
        err = await getError(() => drain(sfClient.getByIds(ApiTestKind.TOOLING.toString(), null as unknown as string[])));
        expect(err.message).to.equal('ids parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it(`Can Handle 404 (${ApiTestKind.UNKNOWN.toString()} Schema)`, async () => {
        mockOrg.onRest(RestAction.GET, /\/sobjects\/Bogus\/$/, 'Not Found', { code: 404 });
        const err = await getError(() => sfClient.getMetadataSchema(ApiTestKind.UNKNOWN.toString()));
        expect(err.message).to.contain(NOT_FOUND);
      });
      it(`Can Handle 404 (${ApiTestKind.DEFAULT.toString()} Record)`, async () => {
        mockOrg.onRest(RestAction.GET, escapeRegex(`/sobjects/Account/${unknownId}/`), 'Not Found', { code: 404 });
        const err = await getError(() => sfClient.getById(ApiTestKind.DEFAULT.toString(), unknownId));
        expect(err.message).to.contain(NOT_FOUND);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/Account/${unknownId}/`);
      });
      it('Can Handle 404 (Tooling Schema)', async () => {
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/Bogus\/$/, 'Not Found', { code: 404 });
        const err = await getError(() => sfClient.getMetadataSchema(ApiTestKind.UNKNOWN.toString(), ApiKind.TOOLING));
        expect(err.message).to.contain(NOT_FOUND);
      });
      it('Can Handle 404 (Tooling Record)', async () => {
        mockOrg.onRest(RestAction.GET, escapeRegex(`/tooling/sobjects/Account/${unknownId}/`), 'Not Found', {
          code: 404,
        });
        const err = await getError(() => sfClient.getById(ApiTestKind.DEFAULT.toString(), unknownId, ApiKind.TOOLING));
        expect(err.message).to.contain(NOT_FOUND);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/tooling/sobjects/Account/${unknownId}/`);
      });
      it('Can Handle JSON error bodies', async () => {
        const errorBody = [{ message: 'bad id', errorCode: 'MALFORMED_ID' }];
        mockOrg.onRest(RestAction.GET, /\/sobjects\/Account\//, errorBody, { code: 400 });
        const err = await getError(() => sfClient.getById('Account', 'bad'));
        expect(err.message).to.contain('(400)');
        expect(err.message).to.contain('MALFORMED_ID');
      });
      it('Can get Tooling Instance', async () => {
        const metaDataType = ApiTestKind.TOOLING.toString();
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/ApexCodeCoverageAggregate\/\w+\/$/, (url: string) =>
          toolingRecords.find((r) => r.Id === idFromUrl(url))
        );
        for (const id of toolingIds) {
          const result = (await sfClient.getById(metaDataType, id, ApiKind.TOOLING)).getContent();
          expect(result.Id).to.equal(id);
        }
        expect(apiCalls().map((c) => c.url)).to.deep.equal(
          toolingIds.map((id) => `${mockOrg.baseUrl}/tooling/sobjects/${metaDataType}/${id}/`)
        );
      });
      it('Can get Tooling Instances', async () => {
        const metaDataType = ApiTestKind.TOOLING.toString();
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/ApexCodeCoverageAggregate\/\w+\/$/, (url: string) =>
          toolingRecords.find((r) => r.Id === idFromUrl(url))
        );
        const results = await drain(sfClient.getByIds(metaDataType, toolingIds, ApiKind.TOOLING));
        expect(results.map((r) => r.getContent().Id)).to.deep.equal(toolingIds);
        expect(results.map((r) => r.id)).to.deep.equal(toolingIds);
      });
      it(`Can get ${ApiTestKind.DEFAULT.toString()} Instance`, async () => {
        const metaDataType = ApiTestKind.DEFAULT.toString();
        mockAccountGet();
        for (const id of accountIds) {
          const result = (await sfClient.getById(metaDataType, id)).getContent();
          expect(result.Id).to.equal(id);
        }
        const calls = apiCalls();
        expect(calls.map((c) => c.url)).to.deep.equal(
          accountIds.map((id) => `${mockOrg.baseUrl}/sobjects/Account/${id}/`)
        );
        for (const call of calls) {
          expect(call.action).to.equal(RestAction.GET);
          expectAuth(call.headers);
        }
      });
      it('Can get VersionData from ContentVersion', async () => {
        const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10]);
        mockOrg.onRest(RestAction.GET, /\/ContentVersion\/\w+\/VersionData\/$/, bytes);
        for (const id of fileIds) {
          const result = await sfClient.getById(ApiTestKind.FILE.toString() + '.VersionData', id);
          expect(result.id).to.equal(id);
          expect(result.isBinary).to.be.true;
          const content = result.getContent();
          expect(content instanceof Buffer).to.be.true;
          expect((content as Buffer).toString('hex')).to.equal(bytes.toString('hex'));
        }
        expect(apiCalls().map((c) => c.url)).to.deep.equal(
          fileIds.map((id) => `${mockOrg.baseUrl}/sobjects/ContentVersion/${id}/VersionData/`)
        );
      });
      it(`Can get ${ApiTestKind.DEFAULT.toString()} Instances`, async () => {
        mockAccountGet();
        const results = await drain(sfClient.getByIds(ApiTestKind.DEFAULT.toString(), accountIds));
        expect(results.map((r) => r.getContent().Id)).to.deep.equal(accountIds);
        expect(results.map((r) => r.getContent().Name)).to.deep.equal(['Acme', 'Globex', 'Initech']);
      });
      it(`Can update ${ApiTestKind.DEFAULT.toString()} Instance`, async () => {
        const metaDataType = ApiTestKind.DEFAULT.toString();
        mockOrg.onRest(RestAction.PATCH, /\/sobjects\/Account\/\w+\/$/, undefined);
        const desc = '2026-01-01T00:00:00.000Z';
        for (const record of accounts) {
          const result = (
            await sfClient.updateByRecord(metaDataType, { Id: record.Id, Description: desc }, 'Id')
          ).getContent();
          expect(result).to.equal(record.Id);
        }
        const calls = apiCalls();
        expect(calls).to.have.length(accounts.length);
        calls.forEach((call, i) => {
          expect(call.action).to.equal(RestAction.PATCH);
          expect(call.url).to.equal(`${mockOrg.baseUrl}/sobjects/Account/${accountIds[i]}/`);
          // The Id is removed from the payload
          expect(call.data).to.deep.equal({ Description: desc });
          expectAuth(call.headers);
        });
      });
      it('Can Handle update errors', async () => {
        mockOrg.onRest(
          RestAction.PATCH,
          /\/sobjects\/Account\//,
          [{ message: 'Required fields are missing: [Name]', errorCode: 'REQUIRED_FIELD_MISSING' }],
          { code: 400 }
        );
        const err = await getError(() => sfClient.updateByRecord('Account', { Id: accountIds[0], Name: null }, 'Id'));
        expect(err.message).to.contain('(400)');
        expect(err.message).to.contain('REQUIRED_FIELD_MISSING');
      });
      it(`Can update ${ApiTestKind.DEFAULT.toString()} Instance via Composite`, async () => {
        const desc = '2026-01-01T00:00:00.000Z';
        const patchObj = {
          allOrNone: false,
          records: accounts.map((record) => ({
            attributes: { type: ApiTestKind.DEFAULT.toString() },
            id: record.Id,
            Description: desc,
          })),
        };
        mockOrg.onRest(RestAction.PATCH, /\/composite\/sobjects\/$/, (_url: string, data: typeof patchObj) =>
          data.records.map((r) => ({ id: r.id, success: true, errors: [] }))
        );

        const results = (await sfClient.doComposite(RestAction.PATCH, patchObj)).getContent();
        expect(results).to.have.length(accounts.length);
        results.forEach((result: any, i: number) => {
          expect(result.errors).to.have.length(0);
          expect(result.success).to.be.true;
          expect(result.id).to.equal(accountIds[i]);
        });

        const calls = apiCalls();
        expect(calls).to.have.length(1);
        expect(calls[0].action).to.equal(RestAction.PATCH);
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/composite/sobjects/`);
        expect(calls[0].data).to.deep.equal(patchObj);
        expectAuth(calls[0].headers);
      });
      it('Can Composite handle partial failures', async () => {
        mockOrg.onRest(RestAction.PATCH, /\/composite\/sobjects\/$/, [
          { id: accountIds[0], success: true, errors: [] },
          { id: accountIds[1], success: false, errors: [{ statusCode: 'ENTITY_IS_DELETED', message: 'deleted' }] },
        ]);
        const results = (await sfClient.doComposite(RestAction.PATCH, { allOrNone: false, records: [] })).getContent();
        expect(results[0].success).to.be.true;
        expect(results[1].success).to.be.false;
        expect(results[1].errors[0].statusCode).to.equal('ENTITY_IS_DELETED');
      });
      it('Can doComposite handle nulls', async () => {
        const err = await getError(() => sfClient.doComposite(RestAction.PATCH, null));
        expect(err.message).to.equal('record parameter is required.');
      });
      it('Can updateByRecord handle nulls', async () => {
        let err = await getError(() => sfClient.updateByRecord(null as unknown as string, null));
        expect(err.message).to.equal('metadataType parameter is required.');
        err = await getError(() => sfClient.updateByRecord(ApiTestKind.DEFAULT.toString(), null));
        expect(err.message).to.equal('record parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it('Can getByRecords handle nulls', async () => {
        let err = await getError(() => drain(sfClient.getByRecords(null as unknown as string, null as unknown as any[])));
        expect(err.message).to.equal('metadataType parameter is required.');
        err = await getError(() => drain(sfClient.getByRecords(ApiTestKind.TOOLING.toString(), null as unknown as any[])));
        expect(err.message).to.equal('records parameter is required.');
      });
      it('Can getByRecords', async () => {
        mockAccountGet();
        const records = accounts.map((a) => ({
          attributes: { type: ApiTestKind.DEFAULT.toString() },
          id: a.Id,
          Description: 'test',
        }));
        const results = await drain(sfClient.getByRecords(ApiTestKind.DEFAULT.toString(), records));
        expect(results.map((r) => r.getContent().Id)).to.deep.equal(accountIds);
        expect(apiCalls().map((c) => c.url)).to.deep.equal(
          accountIds.map((id) => `${mockOrg.baseUrl}/sobjects/Account/${id}/`)
        );
      });
      it('Can updateByRecords handle nulls', async () => {
        let err = await getError(() => drain(sfClient.updateByRecords(null as unknown as string, null as unknown as any[])));
        expect(err.message).to.equal('metadataType parameter is required.');
        err = await getError(() => drain(sfClient.updateByRecords(ApiTestKind.TOOLING.toString(), null as unknown as any[])));
        expect(err.message).to.equal('records parameter is required.');
      });
      it('Can updateByRecords', async () => {
        mockOrg.onRest(RestAction.PATCH, /\/sobjects\/Account\/\w+\/$/, undefined);
        const records = accounts.map((a, i) => ({
          attributes: { type: ApiTestKind.DEFAULT.toString() },
          id: a.Id,
          Description: `test${i}`,
        }));
        const results = await drain(sfClient.updateByRecords(ApiTestKind.DEFAULT.toString(), records));
        expect(results.map((r) => r.id)).to.deep.equal(accountIds);
        results.forEach((r) => expect(r.code).to.equal(204));

        const calls = apiCalls();
        expect(calls).to.have.length(accounts.length);
        calls.forEach((call, i) => {
          expect(call.action).to.equal(RestAction.PATCH);
          expect(call.url).to.equal(`${mockOrg.baseUrl}/sobjects/Account/${accountIds[i]}/`);
          expect(call.data.Description).to.equal(`test${i}`);
          expect(call.data.id).to.be.undefined;
          expectAuth(call.headers);
        });
      });
      it('Can updateByRecords stop on the first error', async () => {
        mockOrg.onRest(RestAction.PATCH, /\/sobjects\/Account\//, 'Not Found', { code: 404 });
        const err = await getError(() =>
          drain(sfClient.updateByRecords('Account', [{ id: accountIds[0] }, { id: accountIds[1] }]))
        );
        expect(err.message).to.contain(NOT_FOUND);
        expect(apiCalls()).to.have.length(1);
      });
      it('Can postObjectMultipart handle nulls', async () => {
        let err = await getError(() => sfClient.postObjectMultipart(null as unknown as string, null, null as unknown as string, null as unknown as string));
        expect(err.message).to.equal('objectName parameter is required.');
        err = await getError(() => sfClient.postObjectMultipart('objectName', null, null as unknown as string, null as unknown as string));
        expect(err.message).to.equal('objectRecord parameter is required.');
        err = await getError(() => sfClient.postObjectMultipart('objectName', 'objectRecord', null as unknown as string, null as unknown as string));
        expect(err.message).to.equal('fileName parameter is required.');
        err = await getError(() => sfClient.postObjectMultipart('objectName', 'objectRecord', 'fileName', null as unknown as string));
        expect(err.message).to.equal('filePath parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it('Can postObjectMultipart', async () => {
        const record = {
          PathOnClient: Setup.csvTestFilePath,
          ContentBody: '',
        };
        mockOrg.onRest(
          RestAction.POST,
          /\/sobjects\/ContentVersion\/$/,
          { id: fileIds[0], success: true, errors: [] },
          { code: 201 }
        );
        const result = await sfClient.postObjectMultipart(
          'ContentVersion',
          record,
          'records.csv',
          Setup.csvTestFilePath
        );
        expect(result.isError).to.be.false;
        expect(result.code).to.equal(201);
        expect(result.id).to.equal(fileIds[0]);

        const calls = apiCalls();
        expect(calls).to.have.length(1);
        expect(calls[0].action).to.equal(RestAction.POST);
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/ContentVersion/`);
        // form-data lower-cases the header names
        expect(calls[0].headers.authorization).to.equal(`Bearer ${mockOrg.testData.accessToken}`);
        expect(calls[0].headers['content-type']).to.match(/^multipart\/form-data; boundary=/);

        const form = calls[0].data as FormData;
        expect(form).to.be.instanceOf(FormData);
        const boundary = form.getBoundary();
        expect(calls[0].headers['content-type']).to.contain(boundary);
        const payload = await readStream(form);
        expect(payload).to.contain(`--${boundary}`);
        // JSON metadata part
        expect(payload).to.contain('Content-Disposition: form-data; name="entity_content"');
        expect(payload).to.contain('Content-Type: application/json');
        expect(payload).to.contain(JSON.stringify(record));
        // File part
        expect(payload).to.contain('Content-Disposition: form-data; name="VersionData"; filename="records.csv"');
        expect(payload).to.contain(fs.readFileSync(Setup.csvTestFilePath, 'utf8'));
        expect(payload.trimEnd().endsWith(`--${boundary}--`)).to.be.true;
      });
      it('Can postObjectMultipart handle errors', async () => {
        mockOrg.onRest(
          RestAction.POST,
          /\/sobjects\/ContentVersion\/$/,
          [{ message: 'bad file', errorCode: 'INVALID_FIELD' }],
          { code: 400 }
        );
        const result = await sfClient.postObjectMultipart(
          'ContentVersion',
          { PathOnClient: 'records.csv' },
          'records.csv',
          Setup.csvTestFilePath
        );
        expect(result.isError).to.be.true;
        expect(result.code).to.equal(400);
        expect(result.id).to.be.undefined;
      });
      it('Can do Handle Nulls', async () => {
        let err = await getError(() => drain(sfClient.do(null as unknown as RestAction, null as unknown as string)));
        expect(err.message).to.equal('action parameter is required.');
        err = await getError(() => drain(sfClient.do(RestAction.GET, null as unknown as string)));
        expect(err.message).to.equal('metadataType parameter is required.');
      });
      it('Can do', async () => {
        mockAccountGet();
        const records = [{ id: accountIds[0] }];
        const results = await drain(sfClient.do(RestAction.GET, 'Account', records, 'id', ApiKind.DEFAULT, [200]));
        expect(results).to.have.length(1);
        expect(results[0].getContent().Id).to.equal(accountIds[0]);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/sobjects/Account/${accountIds[0]}/`);
      });
      it('Can do without records', async () => {
        mockOrg.onRest(RestAction.GET, /\/tooling\/sobjects\/ApexClass\/$/, 'ok', { code: 202 });
        // The apiKind and valid status codes must reach the request (202 is only valid when passed through)
        const results = await drain(sfClient.do(RestAction.GET, 'ApexClass', null, 'id', ApiKind.TOOLING, [202]));
        expect(results).to.have.length(1);
        expect(results[0].isError).to.be.false;
        expect(apiCalls()).to.have.length(1);
        expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/tooling/sobjects/ApexClass/`);
        expect(apiCalls()[0].url).to.not.contain('null');
      });
      it('Has the Bulk 2.0 ingest path', () => {
        expect(ApiKind.BULK_INGEST).to.equal('jobs/ingest/');
      });
      it('Can postObjectMultipart handle an undefined result', async () => {
        sfClient.setApiVersion(60);
        await sfClient.initialize();
        $$.SANDBOX.stub(Utils, 'getRestResult').resolves(undefined);
        const result = await sfClient.postObjectMultipart(
          'ContentVersion',
          { PathOnClient: 'records.csv' },
          'records.csv',
          Setup.csvTestFilePath
        );
        expect(result).to.be.undefined;
      });
      it('Can doAction', async () => {
        mockOrg.onRest(RestAction.GET, /\/limits\/$/, { DailyApiRequests: { Max: 15_000, Remaining: 14_000 } });
        const err = await getError(() => sfClient.doAction(RestAction.GET, null as unknown as string));
        expect(err.message).to.equal('uri parameter is required.');

        await sfClient.initialize();
        const result = await sfClient.doAction(RestAction.GET, `${mockOrg.baseUrl}/limits/`);
        expect(result.body.DailyApiRequests.Max).to.equal(15_000);
        const calls = apiCalls();
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/limits/`);
        expectAuth(calls[0].headers);

        // Explicit headers replace the default ones
        await sfClient.doAction(RestAction.GET, `${mockOrg.baseUrl}/limits/`, null, { 'X-Test': '1' });
        expect(apiCalls()[1].headers).to.deep.equal({ 'X-Test': '1' });
      });
      it('Can doAction follow redirects', async () => {
        const target = `${mockOrg.baseUrl}/sobjects/Account/${accountIds[0]}/`;
        mockOrg.onRest(RestAction.GET, /\/redirect$/, undefined, { code: 301, headers: { location: target } });
        mockOrg.onRest(RestAction.GET, escapeRegex(target), accounts[0]);
        await sfClient.initialize();
        const result = await sfClient.doAction(RestAction.GET, `${mockOrg.baseUrl}/redirect`);
        expect(result.body.Id).to.equal(accountIds[0]);
        expect(apiCalls().map((c) => c.url)).to.deep.equal([`${mockOrg.baseUrl}/redirect`, target]);

        // Not following
        const notFollowed = await sfClient.doAction(
          RestAction.GET,
          `${mockOrg.baseUrl}/redirect`,
          null,
          null,
          null as unknown as number[] | undefined,
          false
        );
        expect(notFollowed.isRedirect).to.be.true;
        expect(notFollowed.redirectUrl).to.equal(target);
      });
      it('Can query handle null', async () => {
        const err = await getError(() => sfClient.query(null as unknown as string));
        expect(err.message).to.equal('soql parameter is required.');
        expect(mockOrg.restCalls).to.have.length(0);
      });
      it('Can query Accounts', async () => {
        const soql = 'SELECT Id, Name FROM Account LIMIT 1';
        mockOrg.onRest(RestAction.GET, /\/query\?q=/, {
          totalSize: 1,
          done: true,
          records: [{ attributes: { type: 'Account' }, Id: accounts[0].Id, Name: accounts[0].Name }],
        });
        const records = await sfClient.query(soql);
        expect(records.body.records[0].Name).to.equal('Acme');
        expect(records.body.done).to.be.true;

        const calls = apiCalls();
        expect(calls).to.have.length(1);
        expect(calls[0].action).to.equal(RestAction.GET);
        // The SOQL is URL encoded
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/query?q=${encodeURIComponent(soql)}`);
        expect(calls[0].url).to.equal(`${mockOrg.baseUrl}/query?q=SELECT%20Id%2C%20Name%20FROM%20Account%20LIMIT%201`);
        expectAuth(calls[0].headers);
      });
      it('Can query Event Management', async () => {
        const soql = "SELECT Id, EventType, LogFile, LogDate, LogFileLength FROM EventLogFile WHERE EventType='API'";
        const logs = [
          {
            Id: '0AT000000000001AAA',
            EventType: 'API',
            LogFile: '/services/data/v60.0/sobjects/EventLogFile/0AT000000000001AAA/LogFile',
            LogDate: '2026-01-01T00:00:00.000+0000',
            LogFileLength: 1024,
          },
        ];
        mockOrg.onRest(RestAction.GET, /\/query\?q=.*EventLogFile/, { totalSize: 1, done: true, records: logs });
        const records = await sfClient.query(soql);
        expect(records.body.records).to.deep.equal(logs);
        expect(apiCalls()[0].url).to.equal(
          `${mockOrg.baseUrl}/query?q=${encodeURIComponent(soql)}`
        );
      });
      it('Can query encode special characters (+ % & #)', async () => {
        const soql = "SELECT Id FROM Account WHERE Name = 'A+B 50% & C#1'";
        mockOrg.onRest(RestAction.GET, /\/query\?q=/, { totalSize: 0, done: true, records: [] });
        await sfClient.query(soql);
        const url = apiCalls()[0].url;
        expect(url).to.contain('A%2BB%2050%25%20%26%20C%231');
        // Nothing after the q= value can be mistaken for another parameter or fragment
        const parsed = new URL(url);
        expect(parsed.hash).to.equal('');
        expect([...parsed.searchParams.keys()]).to.deep.equal(['q']);
        expect(parsed.searchParams.get('q')).to.equal(soql);
      });
      it('Can query pages via nextRecordsUrl (caller follows)', async () => {
        // SfClient.query does not follow nextRecordsUrl itself, so the caller pages with doAction.
        const nextPath = '/services/data/v60.0/query/01gxx0000000001AAA-2000';
        mockOrg.onRest(RestAction.GET, /\/query\?q=/, {
          totalSize: 3,
          done: false,
          nextRecordsUrl: nextPath,
          records: [accounts[0], accounts[1]],
        });
        mockOrg.onRest(RestAction.GET, escapeRegex(nextPath), { totalSize: 3, done: true, records: [accounts[2]] });

        const all: unknown[] = [];
        let page = await sfClient.query('SELECT Id FROM Account');
        all.push(...(page.body.records as unknown[]));
        expect(page.body.done).to.be.false;
        const instanceUrl = await sfClient.getInstanceUrl(false);
        while (!page.body.done) {
          page = await sfClient.doAction(RestAction.GET, `${instanceUrl}${page.body.nextRecordsUrl as string}`);
          all.push(...(page.body.records as unknown[]));
        }
        expect(all.map((r) => (r as { Id: string }).Id)).to.deep.equal(accountIds);
        const calls = apiCalls();
        expect(calls).to.have.length(2);
        expect(calls[1].url).to.equal(`${mockOrg.instanceUrl}${nextPath}`);
        expectAuth(calls[1].headers);
      });
      it('Can query handle errors', async () => {
        mockOrg.onRest(
          RestAction.GET,
          /\/query\?q=/,
          [{ message: "sObject type 'Bogus' is not supported.", errorCode: 'INVALID_TYPE' }],
          { code: 400 }
        );
        const result = await sfClient.query('SELECT Id FROM Bogus');
        expect(result.isError).to.be.true;
        expect(result.code).to.equal(400);
        expect(result.body).to.contain('INVALID_TYPE');
      });
      it('Can getInstanceUrl', async () => {
        expect(await sfClient.getInstanceUrl(false)).to.equal(mockOrg.instanceUrl);
        expect(await sfClient.getInstanceUrl(true)).to.equal(mockOrg.instanceUrl);
      });
    });
  });
});

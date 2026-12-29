import { expect } from 'chai';
import { Org } from '@salesforce/core';
import Utils, { RestAction } from '../../src/helpers/utils.js';
import { SfClient } from '../../src/helpers/sf-client.js';
import { SfQuery } from '../../src/helpers/sf-query.js';
import { SfTasks } from '../../src/helpers/sf-tasks.js';
import { MockOrg, MockTestContext, API_VERSION } from './mock-org.js';

describe('MockOrg Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });

  it('Can answer queries and record SOQL', async () => {
    mockOrg.onQuery(/FROM Lead/, [{ Id: '1' }]).onQuery(/FROM ApexClass/, () => [{ Id: '2' }], { tooling: true });
    expect(await SfQuery.queryOrg(org, 'SELECT Id FROM Lead')).to.have.length(1);
    expect(await SfQuery.queryOrg(org, 'SELECT Id FROM ApexClass', true)).to.have.length(1);
    expect(mockOrg.soql).to.have.length(2);
  });

  it('Can page query results (nextRecordsUrl / queryMore)', async () => {
    const records = Array.from({ length: 5 }, (_v, i) => ({ Id: `00${i}` }));
    mockOrg.onQuery(/FROM Contact/, records, { pageSize: 2 });
    const result = await SfQuery.queryOrg(org, 'SELECT Id FROM Contact');
    expect(result.map((r) => r.Id)).to.deep.equal(['000', '001', '002', '003', '004']);
    // 1 query + 2 queryMore calls
    expect(mockOrg.soql).to.have.length(1);
    expect(mockOrg.queryMoreLocators).to.have.length(2);
  });

  it('Can page tooling query results', async () => {
    mockOrg.onQuery(/FROM ApexClass/, [{ Id: 'a' }, { Id: 'b' }, { Id: 'c' }], { tooling: true, pageSize: 2 });
    const result = await SfQuery.queryOrg(org, 'SELECT Id FROM ApexClass', true);
    expect(result.map((r) => r.Id)).to.deep.equal(['a', 'b', 'c']);
  });

  it('Does not page results that fit in one page', async () => {
    mockOrg.onQuery(/FROM Lead/, [{ Id: '1' }, { Id: '2' }], { pageSize: 2 });
    expect(await SfQuery.queryOrg(org, 'SELECT Id FROM Lead')).to.have.length(2);
  });

  it('Throws on unmocked queries', async () => {
    try {
      await SfQuery.queryOrg(org, 'SELECT Id FROM Account');
      expect.fail();
    } catch (err) {
      expect((err as Error).message).to.contain('SELECT Id FROM Account');
    }
  });

  it('Can answer REST calls', async () => {
    mockOrg
      .onRest(RestAction.GET, /sobjects\/Lead\/describe/, { name: 'Lead' })
      .onRest(RestAction.GET, /text/, 'hi')
      .onRest(RestAction.GET, /bin/, Buffer.from([1, 2]))
      .onRest(RestAction.GET, /missing/, { message: 'nope' }, { code: 404 });
    const client = new SfClient(org);
    expect(await client.getMaxApiVersion()).to.equal(API_VERSION);

    const base = await client.getBaseUri();
    expect(base).to.equal(`${mockOrg.baseUrl}/`);
    const json = await Utils.getRestResult(RestAction.GET, `${base}sobjects/Lead/describe`);
    expect(json!.body!.name).to.equal('Lead');
    expect((await Utils.getRestResult(RestAction.GET, `${base}text`))!.body).to.equal('hi');
    expect((await Utils.getRestResult(RestAction.GET, `${base}bin`))!.isBinary).to.be.true;
    const missing = await Utils.getRestResult(RestAction.GET, `${base}missing`);
    expect(missing!.isError).to.be.true;
    expect(missing!.code).to.equal(404);
    expect(mockOrg.restCalls.length).to.be.greaterThan(3);

    try {
      await Utils.getRestResult(RestAction.GET, `${base}other`);
      expect.fail();
    } catch (err) {
      expect((err as Error).message).to.contain('other');
    }
  });

  it('Can stub metadata and sleep', async () => {
    mockOrg.stubMetadata('describe', { metadataObjects: [{ xmlName: 'ApexClass' }] });
    const types = await SfTasks.describeMetadata(org);
    expect(types).to.have.length(1);
    const start = Date.now();
    await Utils.sleep(5000);
    expect(Date.now() - start).to.be.lessThan(1000);
  });
});

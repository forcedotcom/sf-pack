import { expect } from 'chai';
import { Org } from '@salesforce/core';
import Utils from '../../src/helpers/utils.js';
import SfConnection from '../../src/helpers/sf-connection.js';
import { SfQuery } from '../../src/helpers/sf-query.js';
import { SfTasks } from '../../src/helpers/sf-tasks.js';
import { MockOrg, MockTestContext } from './mock-org.js';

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

  it('Can answer raw connection requests', async () => {
    mockOrg
      .onRequest('GET', /sobjects\/Lead\/describe2$/, () => ({ name: 'Lead' }))
      .onRequest('DELETE', /sobjects\/Lead\/00Q1$/, () => ({ id: '00Q1', success: true, errors: [] }))
      .onRequest(undefined, /missing$/, () => {
        throw new Error('nope');
      });
    const conn = org.getConnection();
    const base = SfConnection.baseUrl(conn);
    expect(await conn.request(`${base}/sobjects/Lead/describe2`)).to.deep.equal({ name: 'Lead' });
    expect(await conn.sobject('Lead').destroy('00Q1')).to.deep.include({ id: '00Q1', success: true });
    expect(mockOrg.connectionRequests).to.have.length(2);
    expect(mockOrg.connectionRequests[1].method).to.equal('DELETE');

    for (const url of [`${base}/missing`, `${base}/other`]) {
      try {
        await conn.request(url);
        expect.fail();
      } catch (err) {
        expect((err as Error).message).to.match(/nope|other/);
      }
    }
  });

  it('Does not treat a Bulk API query job as queryMore', async () => {
    mockOrg.onRequest('GET', /jobs\/query\/750x$/, () => ({ id: '750x', state: 'JobComplete' }));
    const conn = org.getConnection();
    expect(await conn.requestGet(`${SfConnection.baseUrl(conn)}/jobs/query/750x`)).to.deep.include({ id: '750x' });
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

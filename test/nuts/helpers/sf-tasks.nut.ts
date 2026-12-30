import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { JobKinds, SfJobInfo, SfTasks } from '../../../src/helpers/sf-tasks.js';
import { SfQuery } from '../../../src/helpers/sf-query.js';
import SfConnection from '../../../src/helpers/sf-connection.js';
import Setup from '../../helpers/setup.js';

// Real-org ports of the sf-tasks unit tests.
describe('sf-tasks NUTs', () => {
  let org: Org;
  before(async function () {
    org = await Setup.org();
    if (!org) {
      this.skip();
    }
  });

  it('describeMetadata', async () => {
    const results = (await SfTasks.describeMetadata(org))!;
    expect(results).to.be.an('array').with.length.greaterThan(0);
    expect(results[0].xmlName).to.be.a('string');
  });

  it('listMetadata (CustomObject)', async () => {
    const results = [];
    for await (const result of SfTasks.listMetadata(org, 'CustomObject')) {
      results.push(result);
    }
    expect(results).to.have.length.greaterThan(0);
  });

  it('listMetadatas', async () => {
    const results = (await SfTasks.listMetadatas(org, new Set<string>(['CustomObject'])))!;
    expect(results.get('CustomObject')).to.exist;
  });

  it('describeObject (Contact)', async () => {
    const result = (await SfTasks.describeObject(org, 'Contact'))!;
    expect(result.name).to.equal('Contact');
  });

  it('enqueueApexTests runs LeadTest and waits', async function () {
    const records = await SfQuery.queryOrg(org, "SELECT Id, Name FROM ApexClass WHERE Name = 'LeadTest'");
    const testClasses = records.map((r) => ({ id: r.Id as string, name: r.Name as string, parentId: '' }));
    expect(testClasses, 'LeadTest not deployed').to.have.length(1);
    let jobId: string;
    try {
      jobId = (await SfTasks.enqueueApexTests(org, testClasses))!;
    } catch (err) {
      // 500: the DailyAsyncApexTests limit might have been reached
      if ((err as { errorCode?: string }).errorCode === 'ERROR_HTTP_500') {
        this.skip();
      }
      throw err;
    }
    expect(jobId).to.be.a('string');
    for await (const recordCount of SfQuery.waitForApexTests(org, jobId, 600)) {
      if (recordCount === 0) {
        break;
      }
    }
  });

  it('getOrgInfo', async () => {
    const info = (await SfTasks.getOrgInfo(org))!;
    expect(info.accessToken).to.be.a('string');
  });

  it('getTypesForPackage (folder and non-folder types)', async () => {
    const described = new Set<any>([
      {
        directoryName: 'reports',
        inFolder: true,
        metaFile: false,
        suffix: 'report',
        xmlName: 'Report',
        childXmlNames: [],
      },
      {
        directoryName: 'labels',
        inFolder: false,
        metaFile: false,
        suffix: 'labels',
        xmlName: 'CustomLabels',
        childXmlNames: ['CustomLabel'],
      },
    ]);
    let count = 0;
    for await (const type of SfTasks.getTypesForPackage(org, described)) {
      expect(type.name).to.be.a('string');
      count++;
    }
    expect(count).to.be.greaterThan(0);
  });

  it('getConnection', async () => {
    const connection = (await SfTasks.getConnection(Setup.username))!;
    expect(connection.getUsername()).to.be.a('string');
  });

  it('Bulk 2.0 query job completes via waitForJob', async () => {
    const conn = org.getConnection();
    const created = await conn.request<{ id: string }>({
      method: 'POST',
      url: `${SfConnection.baseUrl(conn)}/${JobKinds.BULK_QUERY}`,
      body: JSON.stringify({ operation: 'query', query: 'SELECT Id FROM Account' }),
      headers: { 'content-type': 'application/json' },
    });

    const jobInfo = new SfJobInfo();
    jobInfo.id = created.id;
    jobInfo.jobKind = JobKinds.BULK_QUERY;
    expect(jobInfo.id).to.be.a('string');

    let last!: SfJobInfo;
    for await (const status of SfTasks.waitForJob(org, jobInfo, 120, 1000)) {
      expect(status.id).to.equal(jobInfo.id);
      last = status;
    }
    expect(last, 'waitForJob returned nothing').to.exist;
    expect(last.isDone()).to.be.true;
    expect(last.state).to.equal('Completed');
  });

});

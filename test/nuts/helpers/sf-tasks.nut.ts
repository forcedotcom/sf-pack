import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { SfJobInfo, SfTasks } from '../../../src/helpers/sf-tasks.js';
import { SfQuery } from '../../../src/helpers/sf-query.js';
import { ApiKind, SfClient } from '../../../src/helpers/sf-client.js';
import { RestAction } from '../../../src/helpers/utils.js';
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
    expect(results.get('CustomObject')).to.not.be.undefined;
  });

  it('describeObject (Contact)', async () => {
    const result = (await SfTasks.describeObject(org, 'Contact'))!;
    expect(result.name).to.equal('Contact');
  });

  it('enqueueApexTests runs LeadTest and waits', async function () {
    const testClasses = (await SfQuery.getApexTestClasses(org))!.filter((c) => c.name === 'LeadTest');
    expect(testClasses, 'LeadTest not deployed').to.have.length(1);
    const result = (await SfTasks.enqueueApexTests(org, testClasses))!;
    if (result.isError) {
      // 500: the DailyAsyncApexTests limit might have been reached
      if (result.code === 500) {
        this.skip();
      }
      result.throw();
    }
    expect(result.id).to.be.a('string');
    for await (const recordCount of SfQuery.waitForApexTests(org, result.id!, 600)) {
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

  it('getUnsupportedMetadataTypes (public coverage report)', async () => {
    expect(await SfTasks.getUnsupportedMetadataTypes()).to.be.an('array');
  });

  it('getConnection', async () => {
    const connection = (await SfTasks.getConnection(Setup.username))!;
    expect(connection.getUsername()).to.be.a('string');
  });

  it('Bulk 2.0 query job completes via waitForJob', async () => {
    const client = new SfClient(org);
    const uri = await client.getBaseUri(ApiKind.BULK_QUERY);
    const created = await client.doAction(RestAction.POST, uri, {
      operation: 'query',
      query: 'SELECT Id FROM Account',
    });
    expect(created.isError, JSON.stringify(created.body)).to.be.false;

    const jobInfo = new SfJobInfo();
    jobInfo.id = created.body.id;
    jobInfo.jobKind = ApiKind.BULK_QUERY;
    expect(jobInfo.id).to.be.a('string');

    let last!: SfJobInfo;
    for await (const status of SfTasks.waitForJob(org, jobInfo, 120, 1000)) {
      expect(status.id).to.equal(jobInfo.id);
      last = status;
    }
    expect(last, 'waitForJob returned nothing').to.not.be.undefined;
    expect(last.isDone()).to.be.true;
    expect(last.state).to.equal('Completed');
  });

  it('executeAnonymousBlock succeeds', async () => {
    const apex = `System.debug('executeAnonymousBlock Test Line 1');System.debug('executeAnonymousBlock Test Line 2');`;
    const result = (await SfTasks.executeAnonymousBlock(org, apex))!;
    expect(result.isError).to.be.false;
    expect(result.body.compiled).to.be.true;
    expect(result.body.success).to.be.true;
  });

  it('executeAnonymousBlock returns compile error', async () => {
    const result = (await SfTasks.executeAnonymousBlock(org, 'executeAnonymousBlock Test Line 1'))!;
    expect(result.isError).to.be.true;
    expect(result.body.compiled).to.be.false;
    expect(result.body.success).to.be.false;
  });

  it('getOrgLimits', async () => {
    const result = (await SfTasks.getOrgLimits(org))!;
    expect(result.isError).to.be.false;
    expect(result.body.DailyApiRequests.Max).to.be.a('number');
    expect(result.body.DailyApiRequests.Remaining).to.be.a('number');
  });
});

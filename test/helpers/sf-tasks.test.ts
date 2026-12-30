import { expect } from 'chai';
import { Lifecycle, Org } from '@salesforce/core';
import { MetadataApi } from '@jsforce/jsforce-node/lib/api/metadata.js';
import { DescribeSObjectResult } from '@jsforce/jsforce-node';
import { JobKinds, SfJobInfo, SfTasks } from '../../src/helpers/sf-tasks.js';
import { SfEntity, SfQuery } from '../../src/helpers/sf-query.js';
import { SfUI } from '../../src/helpers/sf-ui.js';
import SfConnection from '../../src/helpers/sf-connection.js';
import { MockOrg, MockTestContext } from './mock-org.js';

describe('SfJobInfo Tests', () => {
  it('Can Check if isDone', async function () {
    let jobInfo = new SfJobInfo();
    expect(jobInfo.isDone()).to.be.false;

    // return this.state === 'Aborted' || this.state === 'Completed' || this.state === 'Failed' || this.state === 'Closed';
    jobInfo.state = 'Aborted';
    expect(jobInfo.isDone()).to.be.true;

    jobInfo = new SfJobInfo();
    jobInfo.state = 'Completed';
    expect(jobInfo.isDone()).to.be.true;

    jobInfo = new SfJobInfo();
    jobInfo.state = 'Failed';
    expect(jobInfo.isDone()).to.be.true;

    jobInfo = new SfJobInfo();
    jobInfo.state = 'Closed';
    expect(jobInfo.isDone()).to.be.true;

    jobInfo = new SfJobInfo();
    jobInfo.state = 'Bogus';
    expect(jobInfo.isDone()).to.be.false;
  });
});

const describeMetadatasTest = new Set<any>([
  {
    directoryName: 'installedPackages',
    inFolder: false,
    metaFile: false,
    suffix: 'installedPackage',
    xmlName: 'InstalledPackage',
    childXmlNames: [],
  },
  {
    childXmlNames: ['CustomLabel'],
    directoryName: 'labels',
    inFolder: false,
    metaFile: false,
    suffix: 'labels',
    xmlName: 'CustomLabels',
  },
  {
    directoryName: 'aura',
    inFolder: false,
    metaFile: false,
    xmlName: 'AuraDefinitionBundle',
    childXmlNames: [],
  },
  {
    directoryName: 'reports',
    inFolder: true,
    metaFile: false,
    suffix: 'report',
    xmlName: 'Report',
    childXmlNames: [],
  },
  {
    directoryName: 'email',
    inFolder: true,
    metaFile: true,
    suffix: 'email',
    xmlName: 'EmailTemplate',
    childXmlNames: [],
  },
]);
describe('Sf Tasks Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  const apiCalls = (): MockOrg['connectionRequests'] => mockOrg.connectionRequests;

  beforeEach(async () => {
    // reset static caches
    (SfTasks as any).proFolderPaths = null;
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });

  describe('describeMetadata Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.describeMetadata(null as unknown as Org)).to.be.null;
    });

    it('Can describeMetadata', async () => {
      mockOrg.stubMetadata('describe', { metadataObjects: [{ xmlName: 'ApexClass' }, { xmlName: 'Profile' }] });
      const results = await SfTasks.describeMetadata(org);
      expect(results!.map((r) => r.xmlName)).to.deep.equal(['ApexClass', 'Profile']);
    });

    it('Can describeMetadata with a single metadata object (not an array)', async () => {
      mockOrg.stubMetadata('describe', { metadataObjects: { xmlName: 'ApexClass' } });
      const results = await SfTasks.describeMetadata(org);
      expect(results!.map((r) => r.xmlName)).to.deep.equal(['ApexClass']);
    });

    it('Returns empty array when there are no metadata objects', async () => {
      mockOrg.stubMetadata('describe', {});
      expect(await SfTasks.describeMetadata(org)).to.deep.equal([]);
    });
  });

  describe('listMetadata Tests', () => {
    it('Can Handle Null', async () => {
      const results = [];
      for await (const result of SfTasks.listMetadata(null as unknown as Org, null as unknown as string)) {
        results.push(result);
      }
      expect(results.length).to.equal(0);
    });

    it('Can listMetadata and filter namespaces', async () => {
      const queries: any[] = [];
      // stubMetadata results can not see the query, so stub list directly
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((query: any) => {
        queries.push(query);
        return Promise.resolve([
          { fullName: 'Account', xmlName: 'CustomObject' },
          { fullName: 'ns__Thing__c', namespacePrefix: 'ns', xmlName: 'CustomObject' },
          { fullName: 'other__Thing__c', namespacePrefix: 'other', xmlName: 'CustomObject' },
        ] as any);
      });

      let results = [];
      for await (const result of SfTasks.listMetadata(org, 'CustomObject')) {
        results.push(result.fullName);
      }
      expect(results).to.deep.equal(['Account']);

      results = [];
      for await (const result of SfTasks.listMetadata(org, 'CustomObject', 'MyFolder', new Set(['ns']))) {
        results.push(result.fullName);
      }
      expect(results).to.deep.equal(['Account', 'ns__Thing__c']);
      expect(queries).to.deep.equal([{ type: 'CustomObject' }, { type: 'CustomObject', folder: 'MyFolder' }]);
    });

    it('Can listMetadata with a single query as an object', async () => {
      const queries: any[] = [];
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((query: any) => {
        queries.push(query);
        return Promise.resolve([] as any);
      });
      for await (const result of SfTasks.listMetadata(org, 'CustomObject')) {
        expect(result).to.be.null;
      }
      expect(queries).to.deep.equal([{ type: 'CustomObject' }]);
    });

    it('Can handle no results', async () => {
      mockOrg.stubMetadata('list', undefined);
      const results = [];
      for await (const result of SfTasks.listMetadata(org, 'CustomObject')) {
        results.push(result);
      }
      expect(results).to.have.length(0);
    });
  });

  describe('listMetadatas Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.listMetadatas(null as unknown as Org, null as unknown as Iterable<string>)).to.be.null;
      expect(await SfTasks.listMetadatas(null as unknown as Org, new Set<string>())).to.be.null;
    });

    it('Can listMetadatas', async () => {
      const stub = $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((queries: any) =>
        Promise.resolve(
          (Array.isArray(queries) ? queries : [queries]).flatMap((q: any) => [
            { fullName: `${q.type as string}1`, type: q.type },
            { fullName: `${q.type as string}2`, type: q.type },
          ]) as any
        )
      );
      const results = await SfTasks.listMetadatas(org, new Set<string>(['CustomObject', 'ApexClass']));
      expect([...results!.keys()]).to.deep.equal(['CustomObject', 'ApexClass']);
      expect(results!.get('CustomObject')!.map((r) => r.fullName)).to.deep.equal(['CustomObject1', 'CustomObject2']);
      expect(results!.get('ApexClass')).to.have.length(2);
      // Both types are listed with a single batched call
      expect(stub.callCount).to.equal(1);
      expect(stub.firstCall.args[0]).to.deep.equal([{ type: 'CustomObject' }, { type: 'ApexClass' }]);
    });

    it('Batches listMetadatas queries 3 at a time', async () => {
      const stub = $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((queries: any) =>
        Promise.resolve(
          (Array.isArray(queries) ? queries : [queries]).map((q: any) => ({
            fullName: `${q.type as string}1`,
            type: q.type,
          })) as any
        )
      );
      const types = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
      const results = await SfTasks.listMetadatas(org, types);
      expect(stub.callCount).to.equal(3);
      expect(stub.getCalls().map((c) => (Array.isArray(c.args[0]) ? c.args[0].length : 1))).to.deep.equal([3, 3, 1]);
      expect([...results!.keys()]).to.deep.equal(types);
      for (const type of types) {
        expect(results!.get(type)!.map((r) => r.fullName)).to.deep.equal([`${type}1`]);
      }
    });
  });

  describe('describeObject Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.describeObject(null as unknown as Org, null as unknown as string)).to.be.null;
      expect(await SfTasks.describeObject(null as unknown as Org, '')).to.be.null;
    });

    it('Can describeObject', async () => {
      // MockOrg does not answer Connection.describe requests, so stub it on the connection
      const stub = $$.SANDBOX.stub(org.getConnection(), 'describe').resolves({ name: 'Contact' } as unknown as DescribeSObjectResult);
      const results = await SfTasks.describeObject(org, 'Contact');
      expect(results!.name).to.equal('Contact');
      expect(stub.calledOnceWith('Contact')).to.be.true;
    });
  });

  describe('enqueueApexTests Tests', () => {
    const queueCalls = (): MockOrg['connectionRequests'] =>
      mockOrg.connectionRequests.filter((c) => c.method === 'POST');

    it('Can Handle Null', async () => {
      expect(await SfTasks.enqueueApexTests(null as unknown as Org)).to.be.null;
    });

    it('Can enqueueApexTests for All', async () => {
      mockOrg.onRequest('POST', /tooling\/runTestsAsynchronous/, () => '707000000000001');
      const jobId = await SfTasks.enqueueApexTests(org, []);
      expect(jobId).to.equal('707000000000001');

      expect(queueCalls()).to.have.length(1);
      const call = queueCalls()[0];
      expect(call.url).to.equal(`${SfConnection.baseUrl(org.getConnection())}/tooling/runTestsAsynchronous/`);
      expect(call.headers).to.deep.equal({ 'content-type': 'application/json' });
      expect(JSON.parse(call.body as string)).to.deep.equal({
        classids: null,
        maxFailedTests: -1,
        testLevel: 'RunLocalTests',
        skipCodeCoverage: false,
      });
    });

    it('Can enqueueApexTests for specific classes and skip coverage', async () => {
      mockOrg.onRequest('POST', /tooling\/runTestsAsynchronous/, () => '707000000000002');
      const jobId = await SfTasks.enqueueApexTests(org, [{ id: '01p1' }, { id: '01p2' }] as SfEntity[], true);
      expect(jobId).to.equal('707000000000002');
      expect(JSON.parse(queueCalls()[0].body as string)).to.deep.equal({
        classids: '01p1,01p2',
        maxFailedTests: -1,
        testLevel: 'RunSpecifiedTests',
        skipCodeCoverage: true,
      });
    });

    it('Rejects with the request error from enqueueApexTests', async () => {
      mockOrg.onRequest('POST', /tooling\/runTestsAsynchronous/, () => {
        throw Object.assign(new Error('limit'), { errorCode: 'ERROR_HTTP_500', name: 'ERROR_HTTP_500' });
      });
      let caught: any;
      try {
        await SfTasks.enqueueApexTests(org, []);
      } catch (err) {
        caught = err;
      }
      expect(caught).to.exist;
      expect(caught.errorCode).to.equal('ERROR_HTTP_500');
      expect(caught.message).to.equal('limit');
    });

    it('Can enqueueApexTests and wait', async () => {
      let queueItemCalls = 0;
      mockOrg
        .onRequest('POST', /tooling\/runTestsAsynchronous/, () => '707000000000003')
        // The parent job has started, then the queue items drain
        .onQuery(/FROM AsyncApexJob/, [])
        .onQuery(/FROM ApexTestQueueItem/, () => (++queueItemCalls < 3 ? [{ ApexClassId: '01p000000000001' }] : []));

      const jobId = await SfTasks.enqueueApexTests(org, [{ id: '01p000000000001', name: 'LeadTest' }] as SfEntity[]);
      expect(jobId).to.equal('707000000000003');

      const counts: number[] = [];
      for await (const recordCount of SfQuery.waitForApexTests(org, jobId, 600)) {
        counts.push(recordCount);
        if (recordCount === 0) {
          break;
        }
      }
      expect(counts[counts.length - 1]).to.equal(0);
      expect(mockOrg.soql.some((q) => q.includes(`ParentJobId = '707000000000003'`))).to.be.true;
    });
  });

  describe('getOrgInfo Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.getOrgInfo(null as unknown as Org)).to.be.null;
    });

    it('Can getOrgInfo', async () => {
      const results = await SfTasks.getOrgInfo(org);
      expect(results!.username).to.equal(mockOrg.testData.username);
      expect(results!.instanceUrl).to.equal(mockOrg.instanceUrl);
      expect(results!.accessToken).to.be.a('string').that.is.not.empty;
    });
  });

  describe('getTypesForPackage Tests', () => {
    it('Can Handle Null', async () => {
      for await (const results of SfTasks.getTypesForPackage(null as unknown as Org, null as unknown as Set<any>)) {
        expect(results).to.be.null;
        expect.fail();
      }
    });

    it('Can getTypesForPackage', async () => {
      const listFor = (query: any): Promise<any[]> => {
        const key = query.folder ? `${query.type as string}:${query.folder as string}` : (query.type as string);
        switch (key) {
          case 'InstalledPackage':
            return Promise.resolve([{ fullName: 'MyPackage' }] as any);
          case 'CustomLabels':
            return Promise.resolve([{ fullName: 'CustomLabels' }] as any);
          case 'AuraDefinitionBundle':
            return Promise.resolve([] as any);
          case 'ReportFolder':
            return Promise.resolve([
              { fullName: 'Parent', id: '00l1' },
              { fullName: 'Child', id: '00l2' },
              { fullName: 'NoSoql', id: '00l3' },
            ] as any);
          case 'Report:Parent':
            return Promise.resolve([{ fullName: 'Parent/Report1' }] as any);
          case 'Report:Child':
            return Promise.resolve([{ fullName: 'Child/Report2' }] as any);
          case 'Report:NoSoql':
            return Promise.resolve([] as any);
          case 'EmailTemplate':
            return Promise.resolve([{ fullName: 'Parent', id: '00l1' }] as any);
          case 'EmailTemplate:Parent':
            return Promise.resolve([{ fullName: 'Parent/Welcome' }] as any);
          default:
            return Promise.reject(new Error(`Unexpected list: ${key}`));
        }
      };
      const listStub = $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((queries: any) =>
        Array.isArray(queries)
          ? Promise.all(queries.map(listFor)).then((r) => r.flat() as any)
          : (listFor(queries) as any)
      );
      mockOrg.onQuery(/FROM Folder/, [
        { Id: '00l1', Name: 'Parent', DeveloperName: 'Parent', ParentId: null, Type: 'Report' },
        { Id: '00l2', Name: 'Child', DeveloperName: 'Child', ParentId: '00l1', Type: 'Report' },
      ]);

      const results = [];
      for await (const result of SfTasks.getTypesForPackage(org, describeMetadatasTest)) {
        results.push(result);
      }
      expect(results.map((r) => r.name)).to.deep.equal([
        'InstalledPackage',
        'CustomLabels',
        'AuraDefinitionBundle',
        'Report',
        'EmailTemplate',
      ]);
      const byName = new Map<string, string[]>(results.map((r) => [r.name as string, r.members as string[]]));
      expect(byName.get('InstalledPackage')).to.deep.equal(['MyPackage']);
      expect(byName.get('CustomLabels')).to.deep.equal(['CustomLabels']);
      expect(byName.get('AuraDefinitionBundle')).to.deep.equal([]);
      // Nested folder paths come from the Folder SOQL, unknown folders fall back to the fullName
      expect(byName.get('Report')).to.deep.equal([
        'Parent',
        'Parent/Report1',
        'Parent/Child',
        'Parent/Child/Report2',
        'NoSoql',
      ]);
      expect(byName.get('EmailTemplate')).to.deep.equal(['Parent', 'Parent/Welcome']);
      // Folder SOQL runs only once
      expect(mockOrg.soql.filter((q) => q.includes('FROM Folder'))).to.have.length(1);
      // The 3 report folders are listed with one batched call instead of 3 calls
      const reportFolderCalls = listStub
        .getCalls()
        .filter((c) => Array.isArray(c.args[0]) && c.args[0].some((q: any) => q.type === 'Report'));
      expect(reportFolderCalls).to.have.length(1);
      expect(reportFolderCalls[0].args[0]).to.have.length(3);
    });

    it('Batches the folder contents 3 folders at a time and keeps the folder order', async () => {
      const folders = ['F1', 'F2', 'F3', 'F4'].map((fullName, i) => ({ fullName, id: `00l${i}` }));
      const stub = $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((queries: any) => {
        const all: any[] = Array.isArray(queries) ? queries : [queries];
        return Promise.resolve(
          all.flatMap((q: any) =>
            q.type === 'DashboardFolder'
              ? folders
              : [{ fullName: `${q.folder as string}/Item` }, { fullName: `${q.folder as string}/Other` }]
          ) as any
        );
      });
      mockOrg.onQuery(/FROM Folder/, []);

      const results = [];
      for await (const result of SfTasks.getTypesForPackage(org, new Set<any>([{ xmlName: 'Dashboard', inFolder: true }]))) {
        results.push(result);
      }
      expect(results[0].members).to.deep.equal([
        'F1', 'F1/Item', 'F1/Other',
        'F2', 'F2/Item', 'F2/Other',
        'F3', 'F3/Item', 'F3/Other',
        'F4', 'F4/Item', 'F4/Other',
      ]);
      // 1 call for the folders, then 2 calls (3 + 1 folders) for their contents instead of 4
      expect(stub.callCount).to.equal(3);
    });

    it('Reports list errors and still yields the type', async () => {
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').rejects(new Error('boom'));
      const warnings: string[] = [];
      const warnListener = (w: string): Promise<void> => {
        warnings.push(w);
        return Promise.resolve();
      };
      Lifecycle.getInstance().onWarning(warnListener);
      const messages: string[] = [];
      const oldCallback = SfUI.writeMessageCallback;
      SfUI.writeMessageCallback = (msg: string): void => {
        messages.push(msg);
      };
      try {
        const results = [];
        for await (const result of SfTasks.getTypesForPackage(org, new Set<any>([{ xmlName: 'ApexClass' }]))) {
          results.push(result);
        }
        expect(results).to.deep.equal([{ name: 'ApexClass', members: [] }]);
        expect(messages.some((m) => m.startsWith('ERROR:'))).to.be.true;
        expect(warnings.some((w) => w.includes("'ApexClass'") && w.includes('boom'))).to.be.true;
      } finally {
        SfUI.writeMessageCallback = oldCallback;
      }
    });
  });

  describe('Org Connection Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.getConnection(null as unknown as string)).to.be.null;
    });

    it('Can connectToOrg', async () => {
      const results = await SfTasks.getConnection(mockOrg.testData.username);
      expect(results).to.exist;
      expect(results!.getUsername()).to.equal(mockOrg.testData.username);
    });
  });
  describe('waitForJob Tests', () => {

    const jobId = '750000000000001';

    const newJob = (kind: string = JobKinds.BULK_INGEST): SfJobInfo => {
      const jobInfo = new SfJobInfo();
      jobInfo.id = jobId;
      jobInfo.jobKind = kind;
      return jobInfo;
    };

    it('Can Handle Null', async () => {
      expect(await SfTasks.getBulkJobStatus(null as unknown as Org, null as unknown as SfJobInfo)).to.be.null;

      for await (const results of SfTasks.waitForJob(null as unknown as Org, null as unknown as SfJobInfo)) {
        expect(results).to.be.null;
      }

      const jobInfo = new SfJobInfo();
      for await (const results of SfTasks.waitForJob(null as unknown as Org, jobInfo)) {
        expect(results).to.be.null;
      }
    });

    it('getBulkJobStatus copies identity and maps JobComplete to a done state', async () => {
      mockOrg.onRequest('GET', /jobs\/ingest\//, () => ({ id: jobId, state: 'JobComplete', createdDate: '2024-01-01' }));
      const jobInfo = newJob();
      jobInfo.batchId = 'batch1';
      jobInfo.statusCount = 2;
      const status = await SfTasks.getBulkJobStatus(org, jobInfo);
      expect(apiCalls()[0].url).to.equal(`${SfConnection.baseUrl(org.getConnection())}/jobs/ingest/${jobId}`);
      expect(status!.id).to.equal(jobId);
      expect(status!.batchId).to.equal('batch1');
      expect(status!.jobKind).to.equal(JobKinds.BULK_INGEST);
      expect(status!.createdDate).to.equal('2024-01-01');
      expect(status!.state).to.equal('Completed');
      expect(status!.isDone()).to.be.true;
      expect(status!.statusCount).to.equal(3);
    });

    it('getBulkJobStatus treats a request error as Failed', async () => {
      mockOrg.onRequest('GET', /jobs\/ingest\//, () => {
        throw Object.assign(new Error('nope'), { errorCode: 'NOT_FOUND', name: 'NOT_FOUND' });
      });
      const status = await SfTasks.getBulkJobStatus(org, newJob());
      expect(status!.state).to.equal('Failed');
      expect(status!.isDone()).to.be.true;
    });

    it('Can waitForJob until JobComplete', async () => {
      const states = ['UploadComplete', 'InProgress', 'InProgress', 'JobComplete'];
      let poll = 0;
      mockOrg.onRequest('GET', /jobs\/ingest\//, () => ({
        id: jobId,
        state: states[poll++],
        createdDate: '2024-01-01',
      }));

      const seen: SfJobInfo[] = [];
      for await (const status of SfTasks.waitForJob(org, newJob(), 60, 500)) {
        seen.push(status);
      }
      expect(seen.map((s) => s.state)).to.deep.equal(['UploadComplete', 'InProgress', 'InProgress', 'Completed']);
      expect(seen.map((s) => s.statusCount)).to.deep.equal([1, 2, 3, 4]);
      expect(seen.every((s) => s.id === jobId && s.jobKind === JobKinds.BULK_INGEST)).to.be.true;
      expect(seen[0].maxStatusCount).to.equal(120);
      expect(poll).to.equal(4);
      expect(apiCalls().filter((c) => c.url === `${SfConnection.baseUrl(org.getConnection())}/jobs/ingest/${jobId}`)).to.have.length(4);
    });

    for (const state of ['Failed', 'Aborted']) {
      it(`waitForJob stops on ${state}`, async () => {
        mockOrg.onRequest('GET', /jobs\/ingest\//, () => ({ id: jobId, state }));
        const seen: string[] = [];
        for await (const status of SfTasks.waitForJob(org, newJob(), 60, 500)) {
          seen.push(status.state);
        }
        expect(seen).to.deep.equal([state]);
      });
    }

    it('waitForJob stops at the max bound', async () => {
      mockOrg.onRequest('GET', /jobs\/ingest\//, () => ({ id: jobId, state: 'InProgress' }));
      const seen: SfJobInfo[] = [];
      // 2 seconds at 500ms per poll = 4 polls
      for await (const status of SfTasks.waitForJob(org, newJob(), 2, 500)) {
        seen.push(status);
      }
      expect(seen).to.have.length(4);
      expect(seen.map((s) => s.statusCount)).to.deep.equal([1, 2, 3, 4]);
      expect(seen[3].state).to.equal('InProgress');
      expect(seen[3].maxStatusCount).to.equal(4);
      expect(apiCalls()).to.have.length(4);
    });

    it('waitForJob polls the URL for the job kind on every poll', async () => {
      let poll = 0;
      mockOrg.onRequest('GET', /jobs\//, () => ({ id: jobId, state: ++poll < 3 ? 'InProgress' : 'JobComplete' }));
      for await (const status of SfTasks.waitForJob(org, newJob(JobKinds.BULK_INGEST), 60, 500)) {
        expect(status.jobKind).to.equal(JobKinds.BULK_INGEST);
      }
      expect(apiCalls()).to.have.length(3);
      for (const call of apiCalls()) {
        expect(call.url).to.equal(`${SfConnection.baseUrl(org.getConnection())}/${JobKinds.BULK_INGEST}${jobId}`);
      }
    });

    it('waitForJob does not mutate the caller jobInfo', async () => {
      mockOrg.onRequest('GET', /jobs\/ingest\//, () => ({ id: jobId, state: 'JobComplete' }));
      const jobInfo = newJob();
      jobInfo.statusCount = 7;
      jobInfo.maxStatusCount = 9;
      const seen: SfJobInfo[] = [];
      for await (const status of SfTasks.waitForJob(org, jobInfo, 60, 500)) {
        seen.push(status);
      }
      expect(seen).to.have.length(1);
      expect(seen[0]).to.not.equal(jobInfo);
      expect(jobInfo.statusCount).to.equal(7);
      expect(jobInfo.maxStatusCount).to.equal(9);
      expect(jobInfo.state).to.not.equal('Completed');
    });

    it('waitForJob does not poll a job that is already done', async () => {
      const jobInfo = newJob();
      jobInfo.state = 'Completed';
      const seen = [];
      for await (const status of SfTasks.waitForJob(org, jobInfo, 60, 500)) {
        seen.push(status);
      }
      expect(seen).to.have.length(0);
      expect(apiCalls()).to.have.length(0);
    });
  });
});

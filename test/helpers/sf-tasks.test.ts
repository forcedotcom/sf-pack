import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { MetadataApi } from '@jsforce/jsforce-node/lib/api/metadata.js';
import { DescribeSObjectResult } from '@jsforce/jsforce-node';
import { SfJobInfo, SfTasks } from '../../src/helpers/sf-tasks.js';
import { SfEntity, SfQuery } from '../../src/helpers/sf-query.js';
import { SfUI } from '../../src/helpers/sf-ui.js';
import { ApiKind } from '../../src/helpers/sf-client.js';
import Constants from '../../src/helpers/constants.js';
import { RestAction, RestResult } from '../../src/helpers/utils.js';
import { MockOrg, MockTestContext } from './mock-org.js';

const JSON_TYPE = { contentType: 'application/json' };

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

describe('Sf Tasks Config Tests', () => {
  // Intentionally no MockTestContext: these read the real CLI config and must work with no org configured
  it('Can Get Config Variable', async () => {
    const existingValue = await SfTasks.getMaxQueryLimit();
    expect(existingValue).to.be.a('number');
  }).timeout(0);

  it('Can Get getDefaultOrgAlias', async () => {
    const existingValue = await SfTasks.getDefaultOrgAlias();
    expect(existingValue === undefined || typeof existingValue === 'string').to.be.true;
  }).timeout(0);
});

describe('Sf Tasks Tests', () => {
  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let org: Org;

  // REST calls excluding the API version discovery GET that every new SfClient makes
  const apiCalls = (): MockOrg['restCalls'] => mockOrg.restCalls.filter((c) => !c.url.endsWith('/services/data'));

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
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((query: any) =>
        Promise.resolve([{ fullName: `${query.type as string}1` }, { fullName: `${query.type as string}2` }] as any)
      );
      const results = await SfTasks.listMetadatas(org, new Set<string>(['CustomObject', 'ApexClass']));
      expect([...results!.keys()]).to.deep.equal(['CustomObject', 'ApexClass']);
      expect(results!.get('CustomObject')!.map((r) => r.fullName)).to.deep.equal(['CustomObject1', 'CustomObject2']);
      expect(results!.get('ApexClass')).to.have.length(2);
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
    it('Can Handle Null', async () => {
      expect(await SfTasks.enqueueApexTests(null as unknown as Org)).to.be.null;
    });

    it('Can enqueueApexTests for All', async () => {
      mockOrg.onRest(RestAction.POST, /tooling\/runTestsAsynchronous/, '"707000000000001"', JSON_TYPE);
      const results = await SfTasks.enqueueApexTests(org, []);
      expect(results!.isError).to.be.false;
      expect(results!.id).to.equal('707000000000001');

      const call = mockOrg.restCalls.find((c) => c.action === RestAction.POST);
      expect(call!.url).to.equal(`${mockOrg.baseUrl}/tooling/runTestsAsynchronous/`);
      expect(call!.data).to.deep.equal({
        classids: null,
        maxFailedTests: -1,
        testLevel: 'RunLocalTests',
        skipCodeCoverage: false,
      });
    });

    it('Can enqueueApexTests for specific classes and skip coverage', async () => {
      mockOrg.onRest(RestAction.POST, /tooling\/runTestsAsynchronous/, '"707000000000002"', JSON_TYPE);
      const results = await SfTasks.enqueueApexTests(org, [{ id: '01p1' }, { id: '01p2' }] as SfEntity[], true);
      expect(results!.id).to.equal('707000000000002');
      const call = mockOrg.restCalls.find((c) => c.action === RestAction.POST);
      expect(call!.data).to.deep.equal({
        classids: '01p1,01p2',
        maxFailedTests: -1,
        testLevel: 'RunSpecifiedTests',
        skipCodeCoverage: true,
      });
    });

    it('Reports errors from enqueueApexTests', async () => {
      mockOrg.onRest(RestAction.POST, /tooling\/runTestsAsynchronous/, { message: 'limit' }, { code: 500 });
      const results = await SfTasks.enqueueApexTests(org, []);
      expect(results!.isError).to.be.true;
      expect(results!.code).to.equal(500);
    });

    it('Can enqueueApexTests and wait', async () => {
      let queueCalls = 0;
      mockOrg
        .onQuery(
          /FROM ApexClass/,
          [
            {
              Id: '01p000000000001',
              Name: 'LeadTest',
              SymbolTable: { methods: [{ annotations: [{ name: 'IsTest' }] }] },
            },
          ],
          { tooling: true }
        )
        .onRest(RestAction.POST, /tooling\/runTestsAsynchronous/, '"707000000000003"', JSON_TYPE)
        // The parent job has started, then the queue items drain
        .onQuery(/FROM AsyncApexJob/, [])
        .onQuery(/FROM ApexTestQueueItem/, () => (++queueCalls < 3 ? [{ ApexClassId: '01p000000000001' }] : []));

      const testClasses = await SfQuery.getApexTestClasses(org);
      expect(testClasses).to.have.length(1);
      const results = await SfTasks.enqueueApexTests(org, testClasses!.slice(0, 1));
      expect(results!.id).to.equal('707000000000003');

      const counts: number[] = [];
      for await (const recordCount of SfQuery.waitForApexTests(org, results!.id!, 600)) {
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
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').callsFake((query: any) => {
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
      });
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
    });

    it('Reports list errors and still yields the type', async () => {
      $$.SANDBOX.stub(MetadataApi.prototype, 'list').rejects(new Error('boom'));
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
      } finally {
        SfUI.writeMessageCallback = oldCallback;
      }
    });
  });

  describe('getSourceTrackingStatus Tests', () => {
    it('Can Handle Null', () => {
      expect(SfTasks.getMapFromSourceTrackingStatus(null as unknown as any[])).to.be.null;
    });
    it('Can Get Map', function () {
      const statuses = [
        {
          state: 'Remote Changed',
          fullName: 'Admin',
          type: 'Profile',
          filePath: 'force-app\\main\\default\\profiles\\Admin.profile-meta.xml',
        },
        {
          state: 'Remote Changed',
          fullName: 'Zip_Code__c-Zip Code Layout',
          type: 'Layout',
          filePath: 'force-app\\main\\default\\layouts\\Zip_Code__c-Zip Code Layout.layout-meta.xml',
        },
        {
          state: 'Remote Changed (Conflict)',
          fullName: 'Conflict Layout',
          type: 'Layout',
          filePath: 'force-app\\main\\default\\layouts\\Conflict Layout.layout-meta.xml',
        },
        {
          state: 'Remote Deleted',
          fullName: 'Zip_Code__c.My_Date__c',
          type: 'CustomField',
          filePath: 'force-app\\main\\default\\objects\\Zip_Code__c\\fields\\My_Date__c.field-meta.xml',
        },
      ];
      const results = SfTasks.getMapFromSourceTrackingStatus(statuses);
      const map = results.map;
      const deletes = results.deletes;
      const conflicts = results.conflicts;

      expect(map).to.not.be.null;
      expect(map).to.be.instanceOf(Map);
      expect(map.get('Profile')[0]).to.equal('Admin');

      expect(conflicts).to.be.instanceOf(Map);
      expect(conflicts.get('Layout')[0]).to.equal('Conflict Layout');

      expect(deletes).to.be.instanceOf(Map);
      expect(deletes.get('CustomField')[0]).to.equal('Zip_Code__c.My_Date__c');

      expect(map.get('Bogus')).to.be.undefined;
    });
  });

  describe('REST Tests', () => {
    it('Can getUnsupportedMetadataTypes', async () => {
      mockOrg.onRest(RestAction.GET, /dx-extended-coverage/, {
        types: {
          ApexClass: { channels: { metadataApi: true } },
          Scontrol: { channels: { metadataApi: false } },
          Portal: { channels: { metadataApi: false } },
        },
      });
      const types = await SfTasks.getUnsupportedMetadataTypes();
      expect(types).to.deep.equal(['Portal', 'Scontrol']);
      expect(mockOrg.restCalls).to.have.length(1);
      expect(mockOrg.restCalls[0].url).to.equal(Constants.METADATA_COVERAGE_REPORT_URL);
      expect(mockOrg.restCalls[0].action).to.equal(RestAction.GET);
    });

    it('Returns empty list when the coverage report fails', async () => {
      mockOrg.onRest(RestAction.GET, /dx-extended-coverage/, { message: 'down' }, { code: 503 });
      expect(await SfTasks.getUnsupportedMetadataTypes()).to.deep.equal([]);
    });

    it('Returns empty list when the report has no types', async () => {
      mockOrg.onRest(RestAction.GET, /dx-extended-coverage/, {});
      expect(await SfTasks.getUnsupportedMetadataTypes()).to.deep.equal([]);
    });

    it('Collects types that are not exposed in Metadata API', () => {
      const types = SfTasks.getUnsupportedMetadataTypesFromReport({
        ApexClass: { channels: { metadataApi: true } },
        Portal: { channels: { metadataApi: false } },
        Scontrol: { channels: { metadataApi: false } },
        MissingChannels: {},
      });
      expect(types).to.deep.equal(['Portal', 'Scontrol']);
    });

    it('Handles missing reports', () => {
      expect(SfTasks.getUnsupportedMetadataTypesFromReport(null)).to.deep.equal([]);
      expect(SfTasks.getUnsupportedMetadataTypesFromReport(undefined)).to.deep.equal([]);
    });
  });

  describe('Org Connection Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.getConnection(null as unknown as string)).to.be.null;
    });

    it('Can connectToOrg', async () => {
      const results = await SfTasks.getConnection(mockOrg.testData.username);
      expect(results).to.not.be.null;
      expect(results!.getUsername()).to.equal(mockOrg.testData.username);
    });
  });

  describe('waitForJob Tests', () => {
    const jobId = '750000000000001';

    const newJob = (kind: ApiKind = ApiKind.BULK_QUERY): SfJobInfo => {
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
      mockOrg.onRest(RestAction.GET, /jobs\/query\//, { id: jobId, state: 'JobComplete', createdDate: '2024-01-01' });
      const jobInfo = newJob();
      jobInfo.batchId = 'batch1';
      jobInfo.statusCount = 2;
      const status = await SfTasks.getBulkJobStatus(org, jobInfo);
      expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/jobs/query/${jobId}`);
      expect(status!.id).to.equal(jobId);
      expect(status!.batchId).to.equal('batch1');
      expect(status!.jobKind).to.equal(ApiKind.BULK_QUERY);
      expect(status!.createdDate).to.equal('2024-01-01');
      expect(status!.state).to.equal('Completed');
      expect(status!.isDone()).to.be.true;
      expect(status!.statusCount).to.equal(3);
    });

    it('getBulkJobStatus treats a REST error as Failed', async () => {
      mockOrg.onRest(RestAction.GET, /jobs\/query\//, { message: 'nope' }, { code: 404 });
      const status = await SfTasks.getBulkJobStatus(org, newJob());
      expect(status!.state).to.equal('Failed');
      expect(status!.isDone()).to.be.true;
    });

    it('Can waitForJob until JobComplete', async () => {
      const states = ['UploadComplete', 'InProgress', 'InProgress', 'JobComplete'];
      let poll = 0;
      mockOrg.onRest(RestAction.GET, /jobs\/query\//, () => ({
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
      expect(seen.every((s) => s.id === jobId && s.jobKind === ApiKind.BULK_QUERY)).to.be.true;
      expect(seen[0].maxStatusCount).to.equal(120);
      expect(poll).to.equal(4);
      expect(apiCalls().filter((c) => c.url === `${mockOrg.baseUrl}/jobs/query/${jobId}`)).to.have.length(4);
    });

    for (const state of ['Failed', 'Aborted']) {
      it(`waitForJob stops on ${state}`, async () => {
        mockOrg.onRest(RestAction.GET, /jobs\/query\//, { id: jobId, state });
        const seen: string[] = [];
        for await (const status of SfTasks.waitForJob(org, newJob(), 60, 500)) {
          seen.push(status.state);
        }
        expect(seen).to.deep.equal([state]);
      });
    }

    it('waitForJob stops at the max bound', async () => {
      mockOrg.onRest(RestAction.GET, /jobs\/query\//, { id: jobId, state: 'InProgress' });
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
      mockOrg.onRest(RestAction.GET, /jobs\//, () => ({ id: jobId, state: ++poll < 3 ? 'InProgress' : 'JobComplete' }));
      for await (const status of SfTasks.waitForJob(org, newJob(ApiKind.BULK_INGEST), 60, 500)) {
        expect(status.jobKind).to.equal(ApiKind.BULK_INGEST);
      }
      expect(apiCalls()).to.have.length(3);
      for (const call of apiCalls()) {
        expect(call.url).to.equal(`${mockOrg.baseUrl}/${ApiKind.BULK_INGEST}${jobId}`);
      }
    });

    it('waitForJob does not mutate the caller jobInfo', async () => {
      mockOrg.onRest(RestAction.GET, /jobs\/query\//, { id: jobId, state: 'JobComplete' });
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

    it('fromRestResult sets an ISO createdDate', () => {
      const before = Date.now();
      const failed = SfJobInfo.fromRestResult(Object.assign(new RestResult(), { isError: true }));
      const queued = SfJobInfo.fromRestResult(Object.assign(new RestResult(), { isError: false, body: '707000000000001' }));
      expect(failed!.state).to.equal('Failed');
      expect(queued!.state).to.equal('Queued');
      expect(queued!.id).to.equal('707000000000001');
      for (const info of [failed, queued]) {
        expect(info!.createdDate).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        expect(Date.parse(info!.createdDate)).to.be.within(before, Date.now());
      }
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

  describe('executeAnonymousBlock Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.executeAnonymousBlock(null as unknown as Org, null as unknown as string)).to.be.null;
    });

    it('Can executeAnonymousBlock', async () => {
      mockOrg.onRest(RestAction.GET, /tooling\/executeAnonymous/, { compiled: true, success: true });
      const apex = `System.debug('executeAnonymousBlock Test Line 1');System.debug('executeAnonymousBlock Test Line 2');`;
      const results = await SfTasks.executeAnonymousBlock(org, apex);
      expect(results!.isError).to.be.false;
      expect(results!.body.compiled).to.be.true;
      expect(results!.body.success).to.be.true;
      expect(apiCalls()[0].url).to.equal(
        `${mockOrg.baseUrl}/tooling/executeAnonymous/?anonymousBody=${encodeURI(apex)}`
      );
    });

    it('Can executeAnonymousBlock and return error', async () => {
      mockOrg.onRest(RestAction.GET, /tooling\/executeAnonymous/, {
        compiled: false,
        success: false,
        compileProblem: 'unexpected token',
      });
      const results = await SfTasks.executeAnonymousBlock(org, 'executeAnonymousBlock Test Line 1');
      expect(results!.isError).to.be.true;
      expect(results!.body.compiled).to.be.false;
      expect(results!.body.success).to.be.false;
    });

    it('Counts a runtime failure as an error', async () => {
      mockOrg.onRest(RestAction.GET, /tooling\/executeAnonymous/, { compiled: true, success: false });
      const results = await SfTasks.executeAnonymousBlock(org, 'throw new Exception();');
      expect(results!.isError).to.be.true;
    });

    it('Passes through HTTP errors', async () => {
      mockOrg.onRest(RestAction.GET, /tooling\/executeAnonymous/, { message: 'denied' }, { code: 403 });
      const results = await SfTasks.executeAnonymousBlock(org, 'System.debug(1);');
      expect(results!.isError).to.be.true;
      expect(results!.code).to.equal(403);
    });
  });

  describe('getOrgLimits Tests', () => {
    it('Can Handle Null', async () => {
      expect(await SfTasks.getOrgLimits(null as unknown as Org)).to.be.null;
    });

    it('Can getOrgLimits', async () => {
      mockOrg.onRest(RestAction.GET, /\/limits\/$/, {
        DailyApiRequests: { Max: 15_000, Remaining: 14_990 },
      });
      const results = await SfTasks.getOrgLimits(org);
      expect(results!.isError).to.be.false;
      expect(results!.body.DailyApiRequests.Max).to.equal(15_000);
      expect(results!.body.DailyApiRequests.Remaining).to.equal(14_990);
      expect(apiCalls()[0].url).to.equal(`${mockOrg.baseUrl}/limits/`);
    });
  });
});

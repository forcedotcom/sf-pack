import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import { ApiKind, SfClient } from '../../../src/helpers/sf-client.js';
import { RestAction } from '../../../src/helpers/utils.js';
import Setup from '../../helpers/setup.js';
import { createRecord, deleteRecord } from './nut-utils.js';

// Real-org ports of the sf-client unit tests. Each test creates the data it needs and removes it afterward.
describe('sf-client NUTs', () => {
  let org: Org;
  let client: SfClient;
  const created: Array<{ type: string; id: string }> = [];

  const makeAccount = async (): Promise<string> => {
    const id = await createRecord(client, 'Account', { Name: `SfPack NUT ${Date.now()}` });
    created.push({ type: 'Account', id });
    return id;
  };

  before(async function () {
    org = await Setup.org();
    if (!org) {
      this.skip();
    }
    client = new SfClient(org);
  });

  after(async () => {
    if (!client) {
      return;
    }
    for (const item of created.reverse()) {
      try {
        await deleteRecord(client, item.type, item.id);
      } catch {
        // best effort - the scratch org is disposable
      }
    }
  });

  it('getInstanceUrl / getMaxApiVersion', async () => {
    expect(await client.getInstanceUrl(false)).to.match(/^https:\/\//);
    expect(await client.getMaxApiVersion()).to.match(/^\d+\.\d+$/);
  });

  it('getMetadataSchema describes Account', async () => {
    const result = await client.getMetadataSchema('Account');
    expect(result.body.name).to.equal('Account');
  });

  it('getById / getByIds read live records', async () => {
    const ids = [await makeAccount(), await makeAccount()];
    for (const id of ids) {
      const result = await client.getById('Account', id);
      expect(result.getContent().Id).to.equal(id);
    }
    let counter = 0;
    for await (const result of client.getByIds('Account', ids)) {
      expect(result.getContent().Id).to.equal(ids[counter++]);
    }
    expect(counter).to.equal(ids.length);
  });

  it('handles real 404s', async () => {
    try {
      await client.getMetadataSchema('Bogus__c');
      expect.fail('expected a 404');
    } catch (err) {
      expect((err as Error).message).to.contain('404');
    }
    try {
      await client.getById('Account', '001000000000000AAA');
      expect.fail('expected a 404');
    } catch (err) {
      expect((err as Error).message).to.contain('404');
    }
  });

  it('updateByRecord (PATCH) and read back', async () => {
    const id = await makeAccount();
    const desc = new Date().toJSON();
    await client.updateByRecord('Account', { Id: id, Description: desc }, 'Id');
    expect((await client.getById('Account', id)).body.Description).to.equal(desc);
  });

  it('updateByRecords (PATCH) and read back', async () => {
    const ids = [await makeAccount(), await makeAccount()];
    const desc = `batch ${Date.now()}`;
    for await (const result of client.updateByRecords(
      'Account',
      ids.map((Id) => ({ Id, Description: desc }))
    )) {
      expect(result.isError).to.be.false;
    }
    for (const id of ids) {
      expect((await client.getById('Account', id)).body.Description).to.equal(desc);
    }
  });

  it('doComposite updates via sobjects collection', async () => {
    const ids = [await makeAccount(), await makeAccount()];
    const desc = `composite ${Date.now()}`;
    const patch = {
      allOrNone: false,
      records: ids.map((id) => ({ attributes: { type: 'Account' }, id, Description: desc })),
    };
    const results = (await client.doComposite(RestAction.PATCH, patch)).getContent();
    for (const result of results) {
      expect(result.success, JSON.stringify(result.errors)).to.be.true;
    }
    for (const id of ids) {
      expect((await client.getById('Account', id)).body.Description).to.equal(desc);
    }
  });

  it('postObjectMultipart uploads a file and VersionData downloads it', async () => {
    const filePath = path.join(Setup.tmpPath, 'nut-upload.csv');
    await fs.mkdir(Setup.tmpPath, { recursive: true });
    await fs.writeFile(filePath, 'a,b\n1,2\n');
    try {
      const result = await client.postObjectMultipart(
        'ContentVersion',
        { PathOnClient: 'nut-upload.csv', Title: 'sf-pack nut upload' },
        'nut-upload.csv',
        filePath
      );
      expect(result.isError, JSON.stringify(result.body)).to.be.false;
      expect(result.id).to.be.a('string');
      created.push({ type: 'ContentVersion', id: result.id as string });

      const download = await client.getById('ContentVersion.VersionData', result.id as string);
      expect(download.isBinary).to.be.true;
      expect((download.getContent() as Buffer).toString()).to.equal('a,b\n1,2\n');
    } finally {
      await fs.rm(filePath, { force: true });
    }
  });

  it('query reads a created Account and EventLogFile', async () => {
    const id = await makeAccount();
    const result = await client.query(`SELECT Id, Name FROM Account WHERE Id = '${id}'`);
    expect(result.body.records).to.have.length(1);
    expect(result.body.records[0].Name).to.be.a('string');

    // EventLogFile may be empty in a fresh org; just make sure the query is valid
    const logs = await client.query(`SELECT Id, EventType FROM EventLogFile WHERE EventType='API'`);
    expect(logs.isError).to.be.false;
  });

  it('getBaseUri(BULK_QUERY) targets the jobs endpoint', async () => {
    expect(await client.getBaseUri(ApiKind.BULK_QUERY)).to.contain('/jobs/query/');
  });
});

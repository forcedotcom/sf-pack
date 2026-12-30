import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import SfConnection from '../../../src/helpers/sf-connection.js';
import Setup from '../../helpers/setup.js';
import { deleteRecord } from './nut-utils.js';

// Real-org checks of what the SfConnection unit tests can only mock (multipart part names, raw blob bytes)
describe('sf-connection NUTs', () => {
  let org: Org;
  const created: Array<{ type: string; id: string }> = [];

  before(async function () {
    org = await Setup.org();
    if (!org) {
      this.skip();
    }
  });

  after(async () => {
    if (!org) {
      return;
    }
    for (const item of created.reverse()) {
      try {
        await deleteRecord(org.getConnection(), item.type, item.id);
      } catch {
        // best effort - the scratch org is disposable
      }
    }
  });

  it('postMultipart uploads a binary file and getBlob downloads the same bytes', async () => {
    const bytes = Buffer.from(Array.from({ length: 512 }, (_v, i) => i % 256));
    const filePath = path.join(Setup.tmpPath, 'nut-upload.bin');
    await fs.mkdir(Setup.tmpPath, { recursive: true });
    await fs.writeFile(filePath, bytes);
    try {
      const result = await SfConnection.postMultipart(
        org,
        'ContentVersion',
        { PathOnClient: 'nut-upload.bin', Title: 'sf-pack nut upload' },
        'nut-upload.bin',
        filePath
      );
      expect(result.isError, JSON.stringify(result.body)).to.be.false;
      expect(result.id).to.be.a('string');

      const download = await SfConnection.getBlob(org.getConnection(), 'ContentVersion', result.id!, 'VersionData');
      expect(download.equals(bytes)).to.be.true;

      const [version] = (
        await org.getConnection().query<{ ContentDocumentId: string }>(
          `SELECT ContentDocumentId FROM ContentVersion WHERE Id = '${result.id!}'`
        )
      ).records;
      created.push({ type: 'ContentDocument', id: version.ContentDocumentId });
    } finally {
      await fs.rm(filePath, { force: true });
    }
  });

  it('getBlob rejects for a missing record', async () => {
    let error: Error | undefined;
    try {
      await SfConnection.getBlob(org.getConnection(), 'ContentVersion', '068000000000000AAA', 'VersionData');
    } catch (err) {
      error = err as Error;
    }
    expect(error, 'a missing record must reject (and not hang)').to.exist;
  });
});

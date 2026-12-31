import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import SfConnection from '../../src/helpers/sf-connection.js';
import { MockOrg, MockTestContext } from './mock-org.js';
import Setup from './setup.js';

describe('SfConnection Tests', () => {
  const $$ = new MockTestContext();
  const suite = 'sf-connection';
  let mockOrg: MockOrg;
  let org: Org;

  beforeEach(async () => {
    await Setup.makeSuiteTmp(suite);
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });
  afterEach(async () => {
    await Setup.removeSuiteTmp(suite);
  });

  describe('getBlob', () => {
    it('returns the raw bytes of the blob field', async () => {
      const bytes = Buffer.from([0, 1, 2, 255]);
      mockOrg.onRequest('GET', /\/sobjects\/ContentVersion\/068x\/VersionData$/, () => bytes);
      const result = await SfConnection.getBlob(org.getConnection(), 'ContentVersion', '068x', 'VersionData');
      expect(result.equals(bytes)).to.be.true;
      expect(mockOrg.connectionRequests).to.have.length(1);
    });
    it('returns text blobs unparsed', async () => {
      mockOrg.onRequest('GET', /\/sobjects\/EventLogFile\/0AT1\/LogFile$/, () => 'a,b\n1,2\n');
      const result = await SfConnection.getBlob(org.getConnection(), 'EventLogFile', '0AT1', 'LogFile');
      expect(result.toString('utf8')).to.equal('a,b\n1,2\n');
    });
    it('rejects on a request error', async () => {
      mockOrg.onRequest('GET', /\/sobjects\/Document\/015x\/Body$/, () => {
        throw new Error('NOT_FOUND');
      });
      try {
        await SfConnection.getBlob(org.getConnection(), 'Document', '015x', 'Body');
        expect.fail();
      } catch (err) {
        expect((err as Error).message).to.equal('NOT_FOUND');
      }
    });
  });

  describe('postMultipart', () => {
    it('posts the record and the file as multipart/form-data', async () => {
      const filePath = Setup.suiteTmp(suite, 'big.txt');
      await fs.writeFile(filePath, 'file content');
      mockOrg.onRequest('POST', /\/sobjects\/ContentVersion\/$/, () => ({ id: '068new', success: true }));
      const result = await SfConnection.postMultipart(org, 'ContentVersion', { Title: 't' }, 'big.txt', filePath);
      expect(result).to.deep.equal({ code: 201, id: '068new', body: { id: '068new', success: true }, isError: false });

      const request = mockOrg.connectionRequests[0];
      expect(request.headers.Authorization).to.match(/^Bearer /);
      const form = request.body as FormData;
      expect(JSON.parse(await (form.get('entity_content') as Blob).text())).to.deep.equal({ Title: 't' });
      const file = form.get('VersionData') as File;
      expect(file.name).to.equal('big.txt');
      expect(await file.text()).to.equal('file content');
    });
    it('reports an HTTP error', async () => {
      const filePath = Setup.suiteTmp(suite, 'big.txt');
      await fs.writeFile(filePath, 'x');
      mockOrg.onRequest(
        'POST',
        /\/sobjects\/Document\/$/,
        () => new Response(JSON.stringify([{ errorCode: 'BAD', message: 'bad' }]), { status: 400 })
      );
      const result = await SfConnection.postMultipart(org, 'Document', {}, 'big.txt', filePath);
      expect(result).to.deep.equal({
        code: 400,
        id: undefined,
        body: [{ errorCode: 'BAD', message: 'bad' }],
        isError: true,
      });
    });
    it('keeps a non-JSON response body as text', async () => {
      const filePath = Setup.suiteTmp(suite, 'big.txt');
      await fs.writeFile(filePath, 'x');
      mockOrg.onRequest('POST', /\/sobjects\/Attachment\/$/, () => new Response('oops', { status: 500 }));
      const result = await SfConnection.postMultipart(org, 'Attachment', {}, 'big.txt', filePath);
      expect(result.body).to.equal('oops');
      expect(result.isError).to.be.true;
    });
    it('rejects an unknown object type', async () => {
      try {
        await SfConnection.postMultipart(org, 'Account', {}, 'a.txt', 'a.txt');
        expect.fail();
      } catch (err) {
        expect((err as Error).message).to.equal('MetaDataInfo not found for: Account.');
      }
    });
  });
});

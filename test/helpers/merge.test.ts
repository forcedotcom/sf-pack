import path from 'node:path';
import { expect } from 'chai';
import { Ux } from '@salesforce/sf-plugins-core';
import Utils, { IOItem } from '../../src/helpers/utils.js';
import xmlMerge from '../../src/helpers/xml-merge.js';
import Setup from './setup.js';
import { MockTestContext } from './mock-org.js';

describe('Xml-Merge Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('xml-merge-legacy');
    await Setup.removeSuiteTmp('xml-merge');
  });

  const testPath = path.join(Setup.testFilesPath, 'merge');
  let workDir: string;
  let source: string;
  let destination: string;

  beforeEach(async () => {
    workDir = Setup.suiteTmp('xml-merge-legacy');
    await Utils.mkDirPath(workDir);
    source = path.join(workDir, 'package-a.xml');
    destination = path.join(workDir, 'package-b.xml');
    await Utils.copyFile(path.join(testPath, 'package-a.save.xml'), source);
    await Utils.copyFile(path.join(testPath, 'package-b.save.xml'), destination);
  });

  afterEach(async () => {
    await Utils.deleteDirectory(workDir);
  });

  describe('Test Xml Merge', () => {
    it('Can Handle Empty package', async () => {
      const testSource = {
        Package: {
          version: '49.0',
        },
      };
      const parsed = await Utils.readObjectFromXmlFile(destination);
      const merged = xmlMerge.mergeObjects(testSource, parsed);
      expect(merged).to.be.an('object');
      expect(merged.destination.Package).to.be.an('object');
      expect(merged.destination.Package.types).to.be.an('array');
      expect(merged.destination.Package.types.length).equals(parsed.Package.types.length);
    });
    it('Merges Packages', async () => {
      await xmlMerge.mergeXmlFiles(source, destination);

      expect(await Utils.pathExists(destination)).to.be.true;

      const merged = await Utils.readObjectFromXmlFile(destination);
      expect(merged).to.be.an('object');
      expect(merged.Package).to.be.an('object');
      expect(merged.Package.types).to.be.an('array');
      expect(merged.Package.types.length).equals(5);

      // ApexClass
      let packType = xmlMerge.getType(merged.Package, 'ApexClass');
      expect(packType).to.be.an('object');
      expect(packType.members).to.be.an('array');
      expect(packType.members.length).equals(6);

      // Report
      packType = xmlMerge.getType(merged.Package, 'Report');
      expect(packType).to.be.an('object');
      expect(packType.members).to.be.an('array');
      expect(packType.members.length).equals(10);

      // CustomObject
      packType = xmlMerge.getType(merged.Package, 'CustomObject');
      expect(packType).to.be.an('object');
      expect(packType.members).to.be.an('array');
      expect(packType.members.length).equals(3);

      // CustomApplication
      packType = xmlMerge.getType(merged.Package, 'CustomApplication');
      expect(packType).to.be.an('object');
      expect(packType.members).to.be.an('array');
      expect(packType.members.length).equals(3);

      // Tabs
      packType = xmlMerge.getType(merged.Package, 'Tabs');
      expect(packType).to.be.an('object');
      expect(packType.members).to.be.an('array');
      expect(packType.members.length).equals(3);
    });
  });
  describe('Test Xml Diff', () => {
    it('Can Handle Empty package', async () => {
      const testSource = {
        Package: {
          version: '49.0',
        },
      };
      const parsed = await Utils.readObjectFromXmlFile(destination);
      const merged = xmlMerge.mergeObjects(testSource, parsed, true);
      expect(merged).to.be.an('object');
      expect(merged.destination.Package).to.be.an('object');
      expect(merged.destination.Package.types).to.be.an('array');
      expect(merged.destination.Package.types.length).equals(parsed.Package.types.length);
    });
    it('Diffs Packages w/Log', async () => {
      const logFilePath = path.join(workDir, 'xml-merge.log');

      await xmlMerge.mergeXmlFiles(source, destination, true, null as unknown as Ux | undefined, logFilePath);

      const sMerged = await Utils.readObjectFromXmlFile(source);
      const dMerged = await Utils.readObjectFromXmlFile(destination);

      // ApexClass
      let sPackType = xmlMerge.getType(sMerged.Package, 'ApexClass');
      let dPackType = xmlMerge.getType(dMerged.Package, 'ApexClass');
      expect(sPackType.members.length).equals(dPackType.members.length);

      // Report
      sPackType = xmlMerge.getType(sMerged.Package, 'Report');
      dPackType = xmlMerge.getType(dMerged.Package, 'Report');
      expect(sPackType.members.length).equals(6);
      expect(dPackType).to.be.null;

      // CustomObject
      sPackType = xmlMerge.getType(sMerged.Package, 'CustomObject');
      dPackType = xmlMerge.getType(dMerged.Package, 'CustomObject');
      expect(sPackType.members.length).equals(1);
      expect(dPackType.members.length).equals(1);

      // CustomApplication
      sPackType = xmlMerge.getType(sMerged.Package, 'CustomApplication');
      dPackType = xmlMerge.getType(dMerged.Package, 'CustomApplication');
      expect(sPackType).to.be.null;
      expect(dPackType.members.length).equals(3);

      // Tabs
      sPackType = xmlMerge.getType(sMerged.Package, 'Tabs');
      dPackType = xmlMerge.getType(dMerged.Package, 'Tabs');
      expect(sPackType).to.be.null;
      expect(dPackType).to.be.null;

      const pathKind = await Utils.getPathKind(logFilePath);
      expect(pathKind).to.equal(IOItem.File);
    });
  });
  describe('Test Xml Merge files (tmp copies)', () => {
    const $$ = new MockTestContext();
    let dir: string;
    let a: string;
    let b: string;
    let log: string;

    beforeEach(async () => {
      dir = Setup.suiteTmp('xml-merge');
      await Utils.mkDirPath(dir);
      a = path.join(dir, 'a.xml');
      b = path.join(dir, 'b.xml');
      log = path.join(dir, 'merge.log');
      await Utils.copyFile(path.join(testPath, 'package-a.save.xml'), a);
      await Utils.copyFile(path.join(testPath, 'package-b.save.xml'), b);
    });

    afterEach(async () => {
      await Utils.deleteDirectory(dir);
    });

    const logLines = async (): Promise<string[]> => (await Utils.readFile(log))!.split(/\r?\n/).filter((l) => l);

    it('logs the merge steps to the log file and ux', async () => {
      const ux = { log: $$.SANDBOX.stub() };
      const result = await xmlMerge.mergeXmlFiles(a, b, false, ux as unknown as Ux, log);
      expect(await logLines()).to.deep.equal([
        `Parsed source package: ${a}`,
        `Parsed destination package: ${b}`,
        `Merged package written: ${b}`,
      ]);
      expect(ux.log.args.map((x) => x[0])).to.deep.equal(await logLines());
      expect(xmlMerge.getType(result.Package, 'ApexClass').members).to.have.length(6);
    });

    it('resets an existing log file on each run', async () => {
      await Utils.writeFile(log, 'stale entry\n');
      await xmlMerge.mergeXmlFiles(a, b, false, null as unknown as Ux | undefined, log);
      expect(await logLines()).to.not.include('stale entry');
      expect(await logLines()).to.have.length(3);
    });

    it('does not touch the destination when the source does not exist', async () => {
      const before = await Utils.readFile(b);
      const missing = path.join(dir, 'missing.xml');
      const result = await xmlMerge.mergeXmlFiles(missing, b, false, null as unknown as Ux | undefined, log);
      expect(result).to.be.undefined;
      expect(await logLines()).to.deep.equal([`Source package does not exist: ${missing}`]);
      expect(await Utils.readFile(b)).to.equal(before);
    });

    it('copies the source when the destination does not exist', async () => {
      const dest = path.join(dir, 'new.xml');
      const result = await xmlMerge.mergeXmlFiles(a, dest, false, null as unknown as Ux | undefined, log);
      expect(await logLines()).to.deep.equal([
        `Parsed source package: ${a}`,
        'Destination package does not exist - using source',
        `Merged package written: ${dest}`,
      ]);
      const written = await Utils.readObjectFromXmlFile(dest);
      expect(written.Package.types).to.have.length(result.Package.types.length as number);
      expect(xmlMerge.getType(written.Package, 'ApexClass').members).to.have.length(3);
    });

    it('does not write anything when comparing against a missing destination', async () => {
      const dest = path.join(dir, 'new.xml');
      const before = await Utils.readFile(a);
      await xmlMerge.mergeXmlFiles(a, dest, true, null as unknown as Ux | undefined, log);
      expect(await logLines()).to.deep.equal([`Parsed source package: ${a}`, 'Destination package does not exist.']);
      expect(await Utils.pathExists(dest)).to.be.false;
      expect(await Utils.readFile(a)).to.equal(before);
    });

    it('logs the error message and rethrows when the merge fails', async () => {
      await Utils.writeFile(b, '<<< not xml');
      const ux = { log: $$.SANDBOX.stub() };
      let error: Error | undefined;
      try {
        await xmlMerge.mergeXmlFiles(a, b, false, ux as unknown as Ux, log);
      } catch (err) {
        error = err as Error;
      }
      expect(error).to.be.instanceOf(Error);
      const firstLine = error!.message.split('\n')[0];
      const lines = await logLines();
      expect(lines.join('\n')).to.contain(firstLine);
      expect(lines).to.not.include('{}');
      expect(ux.log.lastCall.args[0]).to.contain(firstLine);
    });

    it('logs the files written by a compare', async () => {
      await xmlMerge.mergeXmlFiles(a, b, true, null as unknown as Ux | undefined, log);
      expect((await logLines()).pop()).to.equal(`Packages written: ${a} & ${b}`);
    });

    it('logs the error and rethrows it', async () => {
      await Utils.writeFile(a, '<Package><types><unclosed></Package>');
      let error: Error | undefined;
      try {
        await xmlMerge.mergeXmlFiles(a, b, false, null as unknown as Ux | undefined, log);
      } catch (err) {
        error = err as Error;
      }
      expect(error).to.be.instanceOf(Error);
      expect((await logLines()).length).to.be.greaterThan(0);
    });

    it('logMessage stringifies non-string messages, writes to the file when given and always echoes to ux when given', async () => {
      await xmlMerge.logMessage({ some: 'object' } as unknown as string, log);
      expect(await logLines()).to.deep.equal(['{"some":"object"}']);
      const ux = { log: $$.SANDBOX.stub() };
      await xmlMerge.logMessage('no file', undefined, ux as unknown as Ux);
      expect(ux.log.calledOnceWithExactly('no file')).to.be.true;
      await xmlMerge.logMessage('both', log, ux as unknown as Ux);
      expect(ux.log.calledWith('both')).to.be.true;
      expect((await logLines()).pop()).to.equal('both');
    });

    it('mergeXmlToFile merges into an existing file', async () => {
      const srcObj = await Utils.readObjectFromXmlFile(a);
      const merged = await xmlMerge.mergeXmlToFile(srcObj, b);
      expect(xmlMerge.getType(merged.Package, 'ApexClass').members).to.have.length(6);
      const written = await Utils.readObjectFromXmlFile(b);
      expect(xmlMerge.getType(written.Package, 'ApexClass').members).to.have.length(6);
    });

    it('mergeXmlToFile writes the source when the destination does not exist', async () => {
      const dest = path.join(dir, 'new.xml');
      const srcObj = await Utils.readObjectFromXmlFile(a);
      await xmlMerge.mergeXmlToFile(srcObj, dest);
      const written = await Utils.readObjectFromXmlFile(dest);
      expect(xmlMerge.getType(written.Package, 'ApexClass').members).to.deep.equal([
        'ApexClass4',
        'ApexClass5',
        'ApexClass6',
      ]);
    });

    it('getType returns null for an unknown type', () => {
      expect(xmlMerge.getType({ types: [{ name: ['A'] }] }, 'B')).to.be.null;
    });

    it('mergeObjects tolerates a null destination and keeps the source version', () => {
      const result = xmlMerge.mergeObjects({ Package: { version: '58.0', types: [{ name: ['X'], members: ['m'] }] } }, null);
      expect(result.destination.Package.version).to.equal('58.0');
      expect(result.destination.Package.types).to.have.length(1);
    });
  });
});

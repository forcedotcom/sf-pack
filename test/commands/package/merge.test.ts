import path from 'node:path';
import { expect } from 'chai';
import Merge from '../../../src/commands/package/merge.js';
import Utils from '../../../src/helpers/utils.js';
import xmlMerge from '../../../src/helpers/xml-merge.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('package merge Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('pkg-merge');
  });

  const $$ = new MockTestContext();
  const fixtures = path.join(Setup.testFilesPath, 'merge');
  let mockOrg: MockOrg;
  let dir: string;
  let source: string;
  let destination: string;

  const members = async (file: string, type: string): Promise<string[]> => {
    const obj = await Utils.readObjectFromXmlFile(file);
    return (xmlMerge.getType(obj.Package, type)?.members ?? []) as string[];
  };

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    dir = Setup.suiteTmp('pkg-merge');
    await Utils.mkDirPath(dir);
    source = path.join(dir, 'package-a.xml');
    destination = path.join(dir, 'package-b.xml');
    await Utils.copyFile(path.join(fixtures, 'package-a.save.xml'), source);
    await Utils.copyFile(path.join(fixtures, 'package-b.save.xml'), destination);
  });

  afterEach(async () => {
    await Utils.deleteDirectory(dir);
  });

  it('merges the source package into the destination package', async () => {
    const { warnings, exitCode, logs } = await runCommand(Merge, ['-s', source, '-d', destination], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include('Done.');
    expect(logs).to.include(`Parsed source package: ${source}`);
    expect(logs).to.include(`Parsed destination package: ${destination}`);
    expect(logs).to.include(`Merged package written: ${destination}`);

    const merged = await Utils.readObjectFromXmlFile(destination);
    expect(merged.Package.types).to.have.length(5);
    expect(await members(destination, 'ApexClass')).to.have.length(6);
    expect(await members(destination, 'Report')).to.have.length(10);
    // source is untouched by a merge
    expect(await members(source, 'ApexClass')).to.deep.equal(['ApexClass4', 'ApexClass5', 'ApexClass6']);
  });

  it('returns the merged files and compare flag as the result', async () => {
    const { result } = await runCommand(Merge, ['-s', source, '-d', destination], $$, mockOrg);
    expect(result).to.deep.equal({ source, destination, compare: false });
  });

  it('removes common members from both packages with --compare', async () => {
    const before = await members(destination, 'CustomObject');
    expect(before).to.include('Common__c');
    const { warnings, exitCode } = await runCommand(Merge, ['-s', source, '-d', destination, '-c'], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);

    expect(await members(source, 'CustomObject')).to.deep.equal(['Zip__c']);
    expect(await members(destination, 'CustomObject')).to.not.include('Common__c');
    expect(await members(destination, 'CustomObject')).to.have.length(before.length - 1);
  });

  it('creates the destination from the source when it does not exist', async () => {
    const newDest = path.join(dir, 'new.xml');
    const { warnings, exitCode } = await runCommand(Merge, ['-s', source, '-d', newDest], $$, mockOrg);
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(await members(newDest, 'ApexClass')).to.deep.equal(['ApexClass4', 'ApexClass5', 'ApexClass6']);
  });

  it('fails (and leaves the destination alone) when the source does not exist', async () => {
    const before = await Utils.readFile(destination);
    const { exitCode } = await runCommand(Merge, ['-s', path.join(dir, 'missing.xml'), '-d', destination], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(await Utils.readFile(destination)).to.equal(before);
  });

  it('requires the source and destination flags', async () => {
    const { warnings, exitCode } = await runCommand(Merge, ['-s', source], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(warnings.join(' ')).to.match(/destination/i);
  });
});

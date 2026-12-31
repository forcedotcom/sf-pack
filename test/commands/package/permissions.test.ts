import path from 'node:path';
import { expect } from 'chai';
import Permissions from '../../../src/commands/package/permissions.js';
import SfProject from '../../../src/helpers/sf-project.js';
import Utils from '../../../src/helpers/utils.js';
import xmlMerge from '../../../src/helpers/xml-merge.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

describe('package permissions Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('pkg-permissions');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let dir: string;
  let pkgPath: string;
  let listTypes: string[];
  let describeError: Error | undefined;

  const describeResult = {
    metadataObjects: [
      { xmlName: 'Profile' },
      { xmlName: 'PermissionSet' },
      { xmlName: 'ApexClass' },
      { xmlName: 'Layout' },
      { xmlName: 'Flow' },
      // child type is 'adopted' as the xmlName
      { xmlName: 'ObjectParent', childXmlNames: ['CustomField', 'ListView'] },
    ],
  };

  const listing: Record<string, any[]> = {
    Profile: [{ fullName: 'Admin' }],
    PermissionSet: [{ fullName: 'PS_One' }, { fullName: 'PS_Two', namespacePrefix: 'ns' }],
    ApexClass: [{ fullName: 'ZClass' }, { fullName: 'AClass' }],
    Layout: [],
    CustomField: [{ fullName: 'Account.Foo__c' }],
  };

  const getTypes = async (file: string): Promise<Map<string, string[]>> => {
    const obj = await Utils.readObjectFromXmlFile(file);
    const map = new Map<string, string[]>();
    for (const t of obj.Package.types) {
      map.set(t.name[0] as string, t.members as string[]);
    }
    return map;
  };

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    listTypes = [];
    // writing a package reads the default project's API version - don't let a fake project get cached
    $$.SANDBOX.stub(SfProject, 'default').resolves({ sourceApiVersion: '60.0' } as unknown as SfProject);
    describeError = undefined;
    mockOrg.stubMetadata('describe', () => {
      if (describeError) {
        throw describeError;
      }
      return describeResult;
    });
    mockOrg.stubMetadata('list', (query: { type: string }) => {
      listTypes.push(query.type);
      return listing[query.type] ?? [];
    });
    dir = Setup.suiteTmp('pkg-permissions');
    await Utils.mkDirPath(dir);
    pkgPath = path.join(dir, 'package-permissions.xml');
  });

  afterEach(async () => {
    await Utils.deleteDirectory(dir);
  });

  it('writes a package of the default permission metadata types', async () => {
    const { logs, warnings, exitCode } = await runCommand(Permissions, ['-x', pkgPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs[0]).to.equal(
      `Gathering metadata from Org: ${mockOrg.testData.username}(${mockOrg.testData.orgId})`
    );
    expect(logs).to.include(`Generating: ${pkgPath}`);
    // Flow is not a permission type; ObjectParent was adopted as CustomField
    expect(listTypes).to.have.members(['Profile', 'PermissionSet', 'ApexClass', 'Layout', 'CustomField']);
    const progress = logs.filter((l) => l.startsWith('Processed ('));
    expect(progress).to.have.length(5);
    expect(progress[0]).to.equal('Processed (1/5): Profile');
    expect(progress[4]).to.equal('Processed (5/5): CustomField');

    const types = await getTypes(pkgPath);
    expect(types.get('Profile')).to.deep.equal(['Admin']);
    // namespaced member excluded, others sorted
    expect(types.get('PermissionSet')).to.deep.equal(['PS_One']);
    expect(types.get('ApexClass')).to.deep.equal(['AClass', 'ZClass']);
    // empty types get a wildcard
    expect(types.get('Layout')).to.deep.equal(['*']);
    expect(types.get('CustomField')).to.deep.equal(['Account.Foo__c']);
    expect(types.has('Flow')).to.be.false;
  });

  it('returns the package file and its types as the result', async () => {
    const { result } = await runCommand(Permissions, ['-x', pkgPath], $$, mockOrg);
    expect(result).to.deep.equal({
      packageFile: pkgPath,
      types: ['Profile', 'PermissionSet', 'ApexClass', 'Layout', 'CustomField'],
    });
  });

  it('limits the types with --metadata and includes namespaces with --namespaces', async () => {
    const { warnings, exitCode } = await runCommand(
      Permissions,
      ['-x', pkgPath, '-m', 'PermissionSet,ApexClass', '-n', 'ns'],
      $$,
      mockOrg
    );
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(listTypes).to.have.members(['PermissionSet', 'ApexClass']);

    const types = await getTypes(pkgPath);
    expect([...types.keys()]).to.deep.equal(['ApexClass', 'PermissionSet']);
    expect(types.get('PermissionSet')).to.deep.equal(['PS_One', 'PS_Two']);
    expect(xmlMerge.getType((await Utils.readObjectFromXmlFile(pkgPath)).Package, 'Profile')).to.be.null;
  });

  it('includes every matching child type of the same parent', async () => {
    const { warnings, exitCode } = await runCommand(
      Permissions,
      ['-x', pkgPath, '-m', 'CustomField,ListView'],
      $$,
      mockOrg
    );
    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(listTypes).to.have.members(['CustomField', 'ListView']);

    const types = await getTypes(pkgPath);
    expect([...types.keys()]).to.have.members(['CustomField', 'ListView']);
    expect(types.get('CustomField')).to.deep.equal(['Account.Foo__c']);
    expect(types.get('ListView')).to.deep.equal(['*']);
  });

  it('errors when the package folder does not exist', async () => {
    const badPath = path.join(dir, 'nope', 'package.xml');
    const { warnings, exitCode, logs } = await runCommand(Permissions, ['-x', badPath], $$, mockOrg);
    expect(warnings).to.deep.equal([`The specified package folder does not exist: '${path.dirname(badPath)}'`]);
    expect(exitCode).to.equal(1);
    expect(logs).to.deep.equal(['Done.']);
    expect(await Utils.pathExists(badPath)).to.be.false;
  });

  it('reports describe failures as errors', async () => {
    describeError = new Error('describe blew up');
    const { warnings, exitCode } = await runCommand(Permissions, ['-x', pkgPath], $$, mockOrg);
    expect(warnings).to.deep.equal(['describe blew up']);
    expect(exitCode).to.equal(1);
    expect(await Utils.pathExists(pkgPath)).to.be.false;
  });
});

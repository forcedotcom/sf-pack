import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import Constants from '../../src/helpers/constants.js';
import SfProject, { PackageDirectory } from '../../src/helpers/sf-project.js';
import Setup from './setup.js';

describe('PackageDirectory Tests', () => {
  it('Can Create instance', async () => {
    const results = new PackageDirectory();
    expect(results.path).to.equal(null);
    expect(results.default).to.equal(false);
  });
});

describe('SfProject Tests', () => {
  it('Is Not Null', async () => {
    const results = new SfProject();
    expect(results.packageDirectories.length).equals(0);
  });

  it('default Works', async () => {
    const results = await SfProject.default();
    expect(results.packageDirectories).to.deep.include({ path: 'test/force-app', default: true });
  });
  it('It Can getDefaultDirectory', async () => {
    const results = await SfProject.default();
    expect(results.getDefaultDirectory()).to.equal('test/force-app');
  });

  describe('getDefaultDirectory', () => {
    const dir = (dirPath: string, isDefault: boolean): PackageDirectory => {
      const d = new PackageDirectory();
      d.path = dirPath;
      d.default = isDefault;
      return d;
    };
    it('returns the path of the default package directory', () => {
      const project = new SfProject();
      project.packageDirectories = [dir('first', false), dir('second', true), dir('third', true)];
      expect(project.getDefaultDirectory()).to.equal('second');
    });
    it('returns null when no package directory is the default', () => {
      const project = new SfProject();
      project.packageDirectories = [dir('first', false)];
      expect(project.getDefaultDirectory()).to.be.null;
    });
    it('returns null when there are no package directories', () => {
      const project = new SfProject();
      expect(project.getDefaultDirectory()).to.be.null;
      project.packageDirectories = null as unknown as PackageDirectory[];
      expect(project.getDefaultDirectory()).to.be.null;
    });
  });

  describe('deserialize', () => {
    const projDir = path.resolve(Setup.tmpPath, 'delta-gaps-sfproject');
    beforeEach(async () => {
      await fs.rm(projDir, { recursive: true, force: true });
      await fs.mkdir(projDir, { recursive: true });
    });
    afterEach(async () => {
      await fs.rm(projDir, { recursive: true, force: true });
    });

    it('reads the project file at the given path', async () => {
      await fs.writeFile(
        path.join(projDir, 'sfdx-project.json'),
        JSON.stringify({
          packageDirectories: [{ path: 'pkg-a' }, { path: 'pkg-b', default: true }],
          namespace: 'ns',
          sourceApiVersion: '60.0',
        })
      );
      const project = await SfProject.deserialize(projDir);
      expect(project).to.be.instanceOf(SfProject);
      expect(project.namespace).to.equal('ns');
      expect(project.sourceApiVersion).to.equal('60.0');
      expect(project.sfdcLoginUrl).to.equal(Constants.DEFAULT_SFDC_LOGIN_URL);
      expect(project.getDefaultDirectory()).to.equal('pkg-b');
    });
  });

  it('constructor sets the documented defaults', () => {
    const project = new SfProject();
    expect(project.namespace).to.equal('');
    expect(project.sfdcLoginUrl).to.equal(Constants.DEFAULT_SFDC_LOGIN_URL);
    expect(project.sourceApiVersion).to.equal(Constants.DEFAULT_PACKAGE_VERSION);
  });
});

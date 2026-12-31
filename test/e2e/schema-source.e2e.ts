/*
 * Real-org e2e: schema / package / apex scaffold / source commands (incl. source delta).
 * Everything is written below test/tmp/e2e/<suite> (each suite is its own sfdx project), never into test/force-app.
 */
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import Setup from '../helpers/setup.js';
import Utils from '../../src/helpers/utils.js';
import xmlMerge from '../../src/helpers/xml-merge.js';
import { describeRun, e2eUsername, pathExists, removeTempProject, repoRoot, sfPack, tempProject } from './helpers/cli.js';

const LONG = 600_000;

async function listFiles(dir: string): Promise<string[]> {
  if (!(await pathExists(dir))) {
    return [];
  }
  const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}

async function readJson(file: string): Promise<any> {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

describe('e2e schema, package & apex', () => {
  let proj: string;
  let username: string;
  const repoProfiles = path.join(repoRoot, 'test', 'force-app', 'main', 'default', 'profiles');

  before(async () => {
    proj = await tempProject('schema');
    username = await e2eUsername();
  });

  after(async () => {
    await removeTempProject('schema');
  });

  it('schema dictionary creates a missing options file and stops', async function () {
    this.timeout(LONG);
    const optionsFile = path.join(proj, 'dictionary-options.json');
    const run = sfPack<any>(['schema', 'dictionary', '--options', optionsFile], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.equal(optionsFile);
    expect(await pathExists(optionsFile)).to.equal(true);
  });

  it('schema dictionary writes the xlsx for Account only', async function () {
    this.timeout(LONG);
    const optionsFile = path.join(proj, 'dictionary-options.json');
    // Limit the scan to Account (the default scans every object)
    const options = await readJson(optionsFile);
    options.includeCustomObjectNames = ['Account'];
    await fs.writeFile(optionsFile, JSON.stringify(options, null, 2));

    const report = path.join(proj, 'DD-{ORG}.xlsx');
    const run = sfPack<{ reportPath: string; sheets: string[] }>(['schema', 'dictionary', '--options', optionsFile, '-r', report], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    const result = run.json?.result as { reportPath: string; sheets: string[] };
    expect(result?.reportPath, describeRun(run)).to.contain(username);
    expect(result.reportPath).to.not.contain('{ORG}');
    expect(await pathExists(result.reportPath), describeRun(run)).to.equal(true);
    expect((await fs.stat(result.reportPath)).size).to.be.greaterThan(0);
    expect(result.sheets, describeRun(run)).to.include('fields');
    // the scratch tmp file is removed
    expect(await pathExists(path.join(proj, `schema-${username}.tmp`))).to.equal(false);
  });

  it('schema template writes one CSV per type and skips duplicate type names', async function () {
    this.timeout(LONG);
    const report = path.join(proj, 'Tpl-{ORG}.csv');
    // 'account' describes to the same object as 'Account' - only one CSV is expected
    const run = sfPack<any>(['schema', 'template', '-m', 'Account,account', '-r', report], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    const paths: string[] = run.json?.result?.reportPaths;
    expect(paths, describeRun(run)).to.have.length(1);
    expect(paths[0]).to.contain(username);
    expect(paths[0]).to.match(/\.Account\.csv$/);
    expect(await pathExists(paths[0]), describeRun(run)).to.equal(true);
    const lines = (await fs.readFile(paths[0], 'utf8')).split(/\r?\n/).filter(Boolean);
    expect(lines.length, 'header + value rows').to.be.at.least(2);
  });

  it('schema template creates a missing options file and stops', () => {
    const optionsFile = path.join(proj, 'template-options.json');
    const run = sfPack<any>(['schema', 'template', '-m', 'Account', '--options', optionsFile], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.equal(optionsFile);
  });

  it('schema usage writes the xlsx with a sheet for Account', async function () {
    this.timeout(LONG);
    const report = path.join(proj, 'Usage-{ORG}.xlsx');
    const run = sfPack<{ reportPath: string; sheets: string[] }>(['schema', 'usage', '-m', 'Account', '-r', report], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    const result = run.json?.result as { reportPath: string; sheets: string[] };
    expect(result?.reportPath, describeRun(run)).to.contain(username);
    expect(result.sheets, describeRun(run)).to.deep.equal(['Account']);
    expect(await pathExists(result.reportPath)).to.equal(true);
  });

  it('schema profile retrieve writes the profile into the temp project only', async function () {
    this.timeout(LONG);
    const hadRepoProfiles = await pathExists(repoProfiles);
    const run = sfPack<any>(['schema', 'profile', 'retrieve', '-n', 'Admin'], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.profiles, describeRun(run)).to.include('Admin');

    const profilesDir = path.join(proj, 'force-app', 'main', 'default', 'profiles');
    const profileFile = path.join(profilesDir, 'Admin.profile-meta.xml');
    expect(await pathExists(profileFile), describeRun(run)).to.equal(true);
    expect((await fs.stat(profileFile)).size).to.be.greaterThan(0);
    expect(await pathExists(path.join(proj, 'Processing_AcuPack_Temp_DoNotUse'))).to.equal(false);
    // the tracked test project is untouched
    expect(await pathExists(repoProfiles)).to.equal(hadRepoProfiles);
  });

  it('source profile verifies the retrieved profile against the org', async function () {
    this.timeout(LONG);
    // -p is a folder
    const profilesDir = path.join(proj, 'force-app', 'main', 'default', 'profiles');
    const verify = sfPack<any>(['source', 'profile', '-p', profilesDir], { cwd: proj });
    expect(verify.status, describeRun(verify)).to.equal(0);
    expect(verify.json?.result?.filesVerified, describeRun(verify)).to.be.at.least(1);
    expect(verify.json?.result?.objectsNotFoundInOrg, describeRun(verify)).to.be.an('array');
  });

  it('package permissions writes the package file', async function () {
    this.timeout(LONG);
    const packageFile = path.join(proj, 'package-permissions.xml');
    const run = sfPack<any>(['package', 'permissions', '-x', packageFile], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.packageFile, describeRun(run)).to.equal(packageFile);
    expect(run.json?.result?.types, describeRun(run)).to.not.be.empty;
    expect(await pathExists(packageFile)).to.equal(true);
    const pkg = await Utils.readObjectFromXmlFile(packageFile);
    expect(pkg.Package, 'package xml root').to.not.equal(undefined);
  });

  it('package permissions fails when the package folder does not exist', () => {
    const run = sfPack<any>(['package', 'permissions', '-x', path.join(proj, 'nope', 'package.xml')], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(1);
    expect(run.json?.status).to.equal(1);
    expect(run.json?.message).to.contain('does not exist');
  });

  it('package merge merges the source into the destination and leaves the source unchanged', async () => {
    const fixtures = path.join(repoRoot, 'test', 'files', 'merge');
    const source = path.join(proj, 'package-a.xml');
    const destination = path.join(proj, 'package-b.xml');
    await fs.copyFile(path.join(fixtures, 'package-a.save.xml'), source);
    await fs.copyFile(path.join(fixtures, 'package-b.save.xml'), destination);
    const members = async (file: string, type: string): Promise<string[]> => {
      const obj = await Utils.readObjectFromXmlFile(file);
      return (xmlMerge.getType(obj.Package, type)?.members ?? []) as string[];
    };
    const sourceBefore = await fs.readFile(source);
    const destBefore = await members(destination, 'ApexClass');
    const sourceClasses = await members(source, 'ApexClass');
    expect(sourceClasses).to.not.be.empty;

    const run = sfPack<any>(['package', 'merge', '-s', source, '-d', destination], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result, describeRun(run)).to.deep.include({ source, destination, compare: false });

    const merged = await members(destination, 'ApexClass');
    for (const name of [...destBefore, ...sourceClasses]) {
      expect(merged, `ApexClass ${name}`).to.include(name);
    }
    expect(Buffer.compare(sourceBefore, await fs.readFile(source)), 'source is unchanged').to.equal(0);
  });

  it('package build is deprecated and only returns its message', () => {
    const run = sfPack<any>(['package', 'build'], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.message, describeRun(run)).to.be.a('string').and.not.empty;
  });

  it('apex scaffold creates a missing options file and stops', () => {
    const optionsFile = path.join(proj, 'scaffold-options.json');
    const run = sfPack<any>(['apex', 'scaffold', '-s', 'Account', '--options', optionsFile], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.equal(optionsFile);
    expect(run.json?.result?.files).to.equal(undefined);
  });

  it('apex scaffold writes AccountTest.cls and its meta file into the temp project', async function () {
    this.timeout(LONG);
    const run = sfPack<any>(['apex', 'scaffold', '-s', 'Account'], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    const classes = path.join(proj, 'force-app', 'main', 'default', 'classes');
    expect(await pathExists(path.join(classes, 'AccountTest.cls')), describeRun(run)).to.equal(true);
    expect(await pathExists(path.join(classes, 'AccountTest.cls-meta.xml')), describeRun(run)).to.equal(true);
    expect(run.json?.result?.files, describeRun(run)).to.have.length(2);
    const code = await fs.readFile(path.join(classes, 'AccountTest.cls'), 'utf8');
    expect(code).to.contain('public with sharing class AccountTest');
    expect(code).to.contain('insert accountTest;');
    // nothing leaked into the tracked test project
    expect(await pathExists(path.join(repoRoot, 'test', 'force-app', 'main', 'default', 'classes', 'AccountTest.cls'))).to.equal(false);
  });
});

describe('e2e source permissions & xpath', () => {
  let proj: string;
  const fixtureApp = path.join(repoRoot, 'test', 'files', 'force-app');

  before(async () => {
    proj = await tempProject('source');
  });

  after(async () => {
    await removeTempProject('source');
  });

  it('source permissions reads the fixture source and writes the xlsx', async function () {
    this.timeout(LONG);
    // the command only reads the source folder (it changes cwd while scanning), so use a copy
    const copy = path.join(proj, 'fixture-app');
    await fs.cp(fixtureApp, copy, { recursive: true });
    const report = path.join(proj, 'Perms.xlsx');
    const run = sfPack<any>(['source', 'permissions', '-p', copy, '-r', report], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    const result = run.json?.result as { reportPath: string; sheets: string[] };
    expect(result?.reportPath, describeRun(run)).to.equal(report);
    expect(result.sheets, describeRun(run)).to.include.members(['Objects', 'Fields', 'Apex Classes']);
    expect(await pathExists(report)).to.equal(true);
    expect((await fs.stat(report)).size).to.be.greaterThan(0);
  });

  it('source xpath creates a missing options file and stops', async () => {
    const optionsFile = path.join(proj, 'xpath-created.json');
    const run = sfPack<any>(['source', 'xpath', '--options', optionsFile], { cwd: proj });
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.equal(optionsFile);
    const created = await readJson(optionsFile);
    expect(created).to.be.an('array').and.not.empty;
  });

  describe('with a profile to check', () => {
    const profileXPath = "//*[local-name()='Profile']/*[local-name()='fieldPermissions']/*[local-name()='field']/text()";
    const rulesFile = (name: string): string => path.join(proj, name);
    const glob = 'force-app/main/default/profiles/*.profile-meta.xml';

    before(async () => {
      const profiles = path.join(proj, 'force-app', 'main', 'default', 'profiles');
      await fs.mkdir(profiles, { recursive: true });
      await fs.copyFile(path.join(fixtureApp, 'main', 'default', 'profiles', 'sample.profile-meta.xml'), path.join(profiles, 'sample.profile-meta.xml'));
    });

    it('reports a violation (exit 1) when a rule value matches', async () => {
      const file = rulesFile('xpath-hit.json');
      const rules = [[glob, [{ name: 'Bad Field', xPath: profileXPath, values: ['SOS_Data_Codes__c.DoDM_1336_05_Required_Data_Code__c'] }]]];
      await fs.writeFile(file, JSON.stringify(rules));
      const run = sfPack<any>(['source', 'xpath', '--options', file], { cwd: proj });
      expect(run.status, describeRun(run)).to.equal(1);
      const violations = run.json?.result?.violations;
      expect(violations, describeRun(run)).to.not.be.empty;
      expect(violations[0].rule).to.equal('Bad Field');
      expect(violations[0].value).to.contain('DoDM_1336_05_Required_Data_Code__c');
      expect(violations[0].file).to.contain('sample.profile-meta.xml');
    });

    it('reports no violations (exit 0) when nothing matches', async () => {
      const file = rulesFile('xpath-miss.json');
      const rules = [[glob, [{ name: 'Bad Field', xPath: profileXPath, values: ['Nope__c.Not_There__c'] }]]];
      await fs.writeFile(file, JSON.stringify(rules));
      const run = sfPack<any>(['source', 'xpath', '--options', file], { cwd: proj });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.violations, describeRun(run)).to.deep.equal([]);
    });
  });
});

describe('e2e source delta (md5 & git)', () => {
  let proj: string;

  before(async () => {
    proj = await tempProject('delta');
  });

  after(async () => {
    await removeTempProject('delta');
  });

  /** Builds a delta source tree (with md5/git listings) in <proj>/<name> and returns its paths */
  async function build(name: string): Promise<{ root: string; source: string; destination: string; md5: string; git: string }> {
    const root = path.join(proj, name);
    await fs.rm(root, { recursive: true, force: true });
    const source = path.join(root, 'source_folder');
    for await (const file of Setup.createTestFiles(source, 3, root)) {
      expect(file).to.be.a('string');
    }
    return {
      root,
      source,
      destination: path.join(root, 'destination_folder'),
      md5: path.join(root, 'md5.tmp.txt'),
      git: path.join(root, 'git.tmp.txt'),
    };
  }

  for (const kind of ['md5', 'git'] as const) {
    describe(`source delta ${kind}`, () => {
      const deltaFlag = kind === 'md5' ? '-m' : '-g';
      let t: Awaited<ReturnType<typeof build>>;
      let deltaFile: string;

      beforeEach(async () => {
        t = await build(`delta-${kind}`);
        deltaFile = kind === 'md5' ? t.md5 : t.git;
      });

      const args = (extra: string[] = []): string[] => [
        'source', 'delta', kind, deltaFlag, deltaFile, '-s', t.source, '-d', t.destination, ...extra,
      ];

      it('--check is a dry run: counts are reported, nothing is copied or rewritten', async () => {
        const before = await fs.readFile(deltaFile);
        const run = sfPack<any>(args(['--check']), { cwd: proj, org: false });
        expect(run.status, describeRun(run)).to.equal(0);
        expect(run.json, 'stdout is only the JSON envelope').to.not.equal(undefined);
        expect(run.json?.result?.Copy, describeRun(run)).to.be.greaterThan(0);
        expect(await listFiles(t.destination), 'destination stays empty').to.deep.equal([]);
        expect(Buffer.compare(before, await fs.readFile(deltaFile)), `${kind} file is byte-identical`).to.equal(0);
      });

      it('a real run copies the changed files', async () => {
        const run = sfPack<any>(args(), { cwd: proj, org: false });
        expect(run.status, describeRun(run)).to.equal(0);
        expect(run.json?.result?.Copy, describeRun(run)).to.be.greaterThan(0);
        const copied = await listFiles(t.destination);
        expect(copied.length, describeRun(run)).to.equal(run.json?.result?.Copy);
        expect(copied.some((f) => f.endsWith('myfile.0.txt'))).to.equal(true);
      });

      it('-o with a missing file creates it and stops', async () => {
        const optionsFile = path.join(t.root, 'delta-options.json');
        const run = sfPack<any>(['source', 'delta', kind, '-o', optionsFile], { cwd: proj, org: false });
        expect(run.status, describeRun(run)).to.equal(0);
        expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.equal(optionsFile);
        expect(await pathExists(optionsFile)).to.equal(true);
        expect(await listFiles(t.destination)).to.deep.equal([]);
      });

      it('-o is the only source of values: an extra flag is ignored with a warning, --check still honoured', async () => {
        const optionsFile = path.join(t.root, 'delta-options.json');
        await fs.writeFile(
          optionsFile,
          JSON.stringify({
            deltaFilePath: deltaFile,
            source: t.source,
            destination: t.destination,
            isDryRun: false,
            // console logging must still not pollute the --json output
            logAllMessagesToConsole: true,
          })
        );
        const other = path.join(t.root, 'other_destination');
        const run = sfPack<any>(
          ['source', 'delta', kind, '-o', optionsFile, '-d', other, '--check'],
          { cwd: proj, org: false }
        );
        expect(run.status, describeRun(run)).to.equal(0);
        expect(run.json, `stdout must parse as JSON\n${describeRun(run)}`).to.not.equal(undefined);
        const warnings = [...(run.json?.warnings ?? [])].join('\n');
        expect(warnings, describeRun(run)).to.match(/ignoring --destination/);
        // --check -> dry run, and the flag destination was not used
        expect(run.json?.result?.Copy, describeRun(run)).to.be.greaterThan(0);
        expect(await listFiles(t.destination)).to.deep.equal([]);
        expect(await pathExists(other)).to.equal(false);
      });

      it('fails with a message when a required value is missing', () => {
        const run = sfPack<any>(['source', 'delta', kind, '-s', t.source], { cwd: proj, org: false });
        expect(run.status, describeRun(run)).to.equal(1);
        expect(run.json?.message, describeRun(run)).to.contain('Missing required value');
      });
    });
  }

  it('md5: a second real run finds nothing new', async () => {
    const t = await build('delta-md5-again');
    const base = ['source', 'delta', 'md5', '-m', t.md5, '-s', t.source, '-d', t.destination];
    const first = sfPack<any>(base, { cwd: proj, org: false });
    expect(first.status, describeRun(first)).to.equal(0);
    expect(first.json?.result?.Copy).to.be.greaterThan(0);
    // the hash file now holds the real hashes
    const second = sfPack<any>(base, { cwd: proj, org: false });
    expect(second.status, describeRun(second)).to.equal(0);
    expect(second.json?.result, describeRun(second)).to.deep.include({ Copy: 0, Del: 0 });
    expect(second.json?.result?.None, describeRun(second)).to.be.greaterThan(0);
  });

  it('git: a forced file that git reports as deleted stays deleted and is not copied', async () => {
    const root = path.join(proj, 'delta-git-force');
    const source = path.join(root, 'src');
    const destination = path.join(root, 'dst');
    await fs.mkdir(source, { recursive: true });
    await fs.mkdir(destination, { recursive: true });
    const forcedDeleted = path.join(source, 'forced-deleted.txt');
    const changed = path.join(source, 'changed.txt');
    await fs.writeFile(forcedDeleted, 'x\n');
    await fs.writeFile(changed, 'y\n');
    const gitFile = path.join(root, 'git.txt');
    await fs.writeFile(gitFile, `D\t${forcedDeleted}\nM\t${changed}\n`);
    const forceFile = path.join(root, 'force.txt');
    await fs.writeFile(forceFile, `${forcedDeleted}\n`);
    const report = path.join(root, 'deleted.txt');

    const run = sfPack<any>(
      ['source', 'delta', 'git', '-g', gitFile, '-s', source, '-d', destination, '-f', forceFile, '-r', report],
      { cwd: proj, org: false }
    );
    expect(run.status, describeRun(run)).to.equal(0);
    expect(run.json?.result, describeRun(run)).to.deep.include({ Copy: 1, Del: 1 });
    const copied = (await listFiles(destination)).map((f) => path.basename(f));
    expect(copied, describeRun(run)).to.deep.equal(['changed.txt']);
    const deleted = (await fs.readFile(report, 'utf8')).split(/\r?\n/).filter(Boolean);
    expect(deleted, describeRun(run)).to.deep.equal([forcedDeleted]);
  });

  it('git: a forced file that is unchanged is copied as an added file', async () => {
    const root = path.join(proj, 'delta-git-force2');
    const source = path.join(root, 'src');
    const destination = path.join(root, 'dst');
    await fs.mkdir(source, { recursive: true });
    await fs.mkdir(destination, { recursive: true });
    const changed = path.join(source, 'changed.txt');
    const forced = path.join(source, 'forced.txt');
    await fs.writeFile(changed, 'y\n');
    await fs.writeFile(forced, 'z\n');
    const gitFile = path.join(root, 'git.txt');
    await fs.writeFile(gitFile, `M\t${changed}\n`);
    const forceFile = path.join(root, 'force.txt');
    await fs.writeFile(forceFile, `${forced}\n`);

    const run = sfPack<any>(
      ['source', 'delta', 'git', '-g', gitFile, '-s', source, '-d', destination, '-f', forceFile],
      { cwd: proj, org: false }
    );
    expect(run.status, describeRun(run)).to.equal(0);
    const copied = (await listFiles(destination)).map((f) => path.basename(f)).sort();
    expect(copied, describeRun(run)).to.deep.equal(['changed.txt', 'forced.txt']);
  });
});

/*
 * Real-org e2e: admin user access/unmask, admin workspace delete, apex coverage execute/report/clear.
 * NOT covered: the DailyAsyncApexTests (HTTP 500) error branch of coverage execute - the limit can't be forced.
 */
import path from 'node:path';
import { promises as fs, readFileSync } from 'node:fs';
import { expect } from 'chai';
import * as XLSX from 'xlsx';
import { describeRun, e2eConn, e2eUsername, pathExists, removeTempProject, sfPack, tempProject } from './helpers/cli.js';

const SUITE = 'admin-apex';
/** The non-test class in test/force-app (covered by SfPackCoverageTest), so coverage rows exist */
const COVERED_CLASS = 'SfPackCoverage';
const ID_707 = /^707[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/;

let project: string;
let username: string;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls (in-process) until no Apex test queue items are outstanding for the job (bounded) */
async function waitForJob(jobId: string, maxMs = 10 * 60_000): Promise<void> {
  const conn = await e2eConn();
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const queue = await conn.query(
      `SELECT Id FROM ApexTestQueueItem WHERE ParentJobId = '${jobId}' AND Status NOT IN ('Completed','Failed','Aborted')`
    );
    const job = await conn.query(`SELECT Status FROM AsyncApexJob WHERE Id = '${jobId}'`);
    const status = job.records[0]?.Status as string | undefined;
    if (queue.totalSize === 0 && status && !['Queued', 'Preparing', 'Processing', 'Holding'].includes(status)) {
      return;
    }
    await sleep(10_000);
  }
  throw new Error(`Apex test job ${jobId} did not finish in time`);
}

async function aggregates(): Promise<Array<{ id: string; name: string }>> {
  const conn = await e2eConn();
  const res = await conn.tooling.query<{ Id: string; ApexClassOrTrigger: { Name: string } }>(
    'SELECT Id, ApexClassOrTrigger.Name FROM ApexCodeCoverageAggregate'
  );
  return res.records.map((r) => ({ id: r.Id, name: r.ApexClassOrTrigger?.Name }));
}

function sheetNames(file: string): string[] {
  return XLSX.read(readFileSync(file)).SheetNames;
}

describe('e2e admin + apex coverage', () => {
  before(async () => {
    project = await tempProject(SUITE);
    username = await e2eUsername();
  });

  after(async () => {
    await removeTempProject(SUITE);
  });

  describe('admin user access', () => {
    it('writes a report with {ORG} resolved to the username', function () {
      this.timeout(300_000);
      const run = sfPack<{ reportPath: string; sheets: string[] }>(['admin', 'user', 'access', '-r', 'UA-{ORG}.xlsx'], {
        cwd: project,
      });
      expect(run.status, describeRun(run)).to.equal(0);
      const result = run.json?.result;
      expect(result, describeRun(run)).to.be.an('object');
      expect(path.isAbsolute(result!.reportPath), describeRun(run)).to.equal(true);
      expect(result!.reportPath, describeRun(run)).to.contain(username);
      expect(result!.reportPath, describeRun(run)).to.not.contain('{ORG}');
      expect(path.dirname(result!.reportPath)).to.equal(project);
      expect(result!.sheets, describeRun(run)).to.be.an('array').that.is.not.empty;
      return pathExists(result!.reportPath).then((exists) => {
        expect(exists, describeRun(run)).to.equal(true);
        expect(sheetNames(result!.reportPath).length).to.be.greaterThan(0);
      });
    });
  });

  describe('admin user unmask', () => {
    let userId: string;
    let email: string;

    before(async () => {
      const conn = await e2eConn();
      const res = await conn.query<{ Id: string; Email: string }>(`SELECT Id, Email FROM User WHERE Username = '${username}'`);
      userId = res.records[0].Id;
      email = res.records[0].Email;
    });

    const emailNow = async (): Promise<string> => {
      const conn = await e2eConn();
      return (await conn.query<{ Email: string }>(`SELECT Email FROM User WHERE Id = '${userId}'`)).records[0].Email;
    };

    it('creates a missing options file and stops', async () => {
      const file = path.join(project, 'unmask-options.json');
      const run = sfPack<{ optionsFileCreated: string }>(['admin', 'user', 'unmask', '--options', file], { cwd: project });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.be.a('string');
      expect(await pathExists(file), describeRun(run)).to.equal(true);
    });

    it('still accepts the deprecated -f alias', async () => {
      const file = path.join(project, 'unmask-alias.json');
      const run = sfPack<{ optionsFileCreated: string }>(['admin', 'user', 'unmask', '-f', file], { cwd: project });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.optionsFileCreated, describeRun(run)).to.be.a('string');
      expect(await pathExists(file), describeRun(run)).to.equal(true);
    });

    it('leaves an unmasked user untouched', async () => {
      const run = sfPack<{ unmasked: string[]; failed: unknown[]; notFound: string[] }>(
        ['admin', 'user', 'unmask', '-l', username],
        { cwd: project }
      );
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result, describeRun(run)).to.deep.equal({ unmasked: [], failed: [], notFound: [] });
      expect(await emailNow()).to.equal(email);
    });

    it('reports an unknown username in notFound with exit 1', () => {
      const unknown = 'nobody-e2e@sf-pack-org.com';
      const run = sfPack<{ unmasked: string[]; failed: unknown[]; notFound: string[] }>(
        ['admin', 'user', 'unmask', '-l', `${username},${unknown}`],
        { cwd: project }
      );
      expect(run.status, describeRun(run)).to.equal(1);
      expect(JSON.stringify(run.json), describeRun(run)).to.contain(unknown);
      // the real user must not be reported as missing
      expect(run.stdout, describeRun(run)).to.not.contain(`"notFound":["${username}"`);
    });
  });

  describe('admin workspace delete', () => {
    const userWorkspaces = async (): Promise<string[]> => {
      const conn = await e2eConn();
      const user = await conn.query(`SELECT Id FROM User WHERE Username = '${username}'`);
      const res = await conn.tooling.query<{ Id: string }>(
        `SELECT Id FROM IDEWorkspace WHERE CreatedById = '${user.records[0].Id as string}'`
      );
      return res.records.map((r) => r.Id).sort();
    };

    it('deletes the running user workspaces, then is a no-op', async function () {
      this.timeout(300_000);
      let before = await userWorkspaces();
      if (before.length === 0) {
        try {
          const conn = await e2eConn();
          const user = await conn.query(`SELECT Id FROM User WHERE Username = '${username}'`);
          const created = await conn.tooling
            .sobject('IDEWorkspace')
            .create({ Name: 'sfpack-e2e', UserId: user.records[0].Id, Content: Buffer.from('{}').toString('base64') });
          if (!created.success) {
            throw new Error(JSON.stringify(created));
          }
          before = await userWorkspaces();
        } catch (err) {
          // eslint-disable-next-line no-console
          console.log(`      (skipped: cannot create an IDEWorkspace via tooling: ${(err as Error).message})`);
          this.skip();
        }
      }
      expect(before.length).to.be.greaterThan(0);

      const run = sfPack<{ deleted: string[]; failed: unknown[] }>(['admin', 'workspace', 'delete'], { cwd: project });
      expect(run.status, describeRun(run)).to.equal(0);
      expect([...(run.json?.result?.deleted ?? [])].sort(), describeRun(run)).to.deep.equal(before);
      expect(run.json?.result?.failed, describeRun(run)).to.deep.equal([]);
      expect(await userWorkspaces()).to.have.length(0);

      const again = sfPack<{ deleted: string[]; failed: unknown[] }>(['admin', 'workspace', 'delete'], { cwd: project });
      expect(again.status, describeRun(again)).to.equal(0);
      expect(again.json?.result?.deleted, describeRun(again)).to.deep.equal([]);
      expect(again.json?.result?.failed, describeRun(again)).to.deep.equal([]);
    });
  });

  // Ordered: each step builds on the previous one
  describe('apex coverage', () => {
    let reportPath: string;

    it('execute -w 0 queues and returns immediately', async function () {
      this.timeout(15 * 60_000);
      const run = sfPack<{ jobId: string; remaining?: number }>(['apex', 'coverage', 'execute', '-w', '0'], {
        cwd: project,
      });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.jobId, describeRun(run)).to.match(ID_707);
      expect(run.json?.result, describeRun(run)).to.not.have.property('remaining');
      await waitForJob(run.json!.result!.jobId);
    });

    it('execute -w 15 waits for completion', function () {
      this.timeout(16 * 60_000);
      const run = sfPack<{ jobId: string; remaining?: number }>(['apex', 'coverage', 'execute', '-w', '15'], {
        cwd: project,
      });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.remaining, describeRun(run)).to.equal(0);
      expect(run.json?.result?.jobId, describeRun(run)).to.match(ID_707);
    });

    it('report writes a workbook with the coverage data', async function () {
      this.timeout(300_000);
      const run = sfPack<{ reportPath: string; sheets: string[] }>(['apex', 'coverage', 'report', '-r', 'Cov-{ORG}.xlsx'], {
        cwd: project,
      });
      expect(run.status, describeRun(run)).to.equal(0);
      reportPath = run.json!.result!.reportPath;
      expect(path.isAbsolute(reportPath), describeRun(run)).to.equal(true);
      expect(reportPath, describeRun(run)).to.contain(username);
      expect(reportPath, describeRun(run)).to.not.contain('{ORG}');
      expect(await pathExists(reportPath), describeRun(run)).to.equal(true);

      const sheets = run.json!.result!.sheets;
      expect(sheets, describeRun(run)).to.include('Code Coverage Details');
      expect(sheets, describeRun(run)).to.include('Apex Test Failures');
      expect(sheets.some((s) => s.endsWith('Code Coverage') || s.includes('Code Cover'))).to.equal(true);

      const wb = XLSX.read(readFileSync(reportPath));
      expect(wb.SheetNames).to.deep.equal(sheets);
      const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Code Coverage Details'], { header: 1 });
      expect(rows[0]).to.deep.equal(['Class Name', 'Covered Lines', 'Uncovered Lines', '% Covered']);
      // The report lists what the org holds as aggregates (coverage rows only exist for non-test classes,
      // so test/force-app has SfPackCoverage, covered by SfPackCoverageTest)
      const names = (await aggregates()).map((a) => a.name);
      expect(names, 'SfPackCoverage has no coverage aggregate after the run').to.include(COVERED_CLASS);
      const reported = rows.slice(1).map((r) => r[0]);
      for (const name of new Set(names)) {
        expect(reported, `aggregate ${name} missing from report`).to.include(name);
      }
      // eslint-disable-next-line no-console
      console.log(`      (org aggregates after the run: ${names.length ? [...new Set(names)].join(', ') : 'none'})`);
    });

    // Salesforce re-derives an aggregate (new Id, same CreatedDate) as soon as it is deleted, even when the
    // ApexCodeCoverage rows are deleted too, so assert the deleted ids are gone, not that no aggregates remain.
    it('clear -n SfPackCoverage deletes only its aggregates', async function () {
      this.timeout(300_000);
      const before = await aggregates();
      const expected = before.filter((a) => a.name === COVERED_CLASS).map((a) => a.id);
      const others = before.filter((a) => a.name !== COVERED_CLASS).map((a) => a.id);
      expect(expected, 'no SfPackCoverage aggregate to clear').to.not.be.empty;
      const run = sfPack<{ deleted: Array<{ type: string; id: string }> }>(
        ['apex', 'coverage', 'clear', '-n', COVERED_CLASS],
        { cwd: project }
      );
      expect(run.status, describeRun(run)).to.equal(0);
      const deleted = run.json!.result!.deleted;
      expect(deleted.map((d) => d.id).sort(), describeRun(run)).to.deep.equal(expected.sort());
      for (const d of deleted) {
        expect(d.type).to.equal('ApexCodeCoverageAggregate');
      }
      const afterIds = (await aggregates()).map((a) => a.id);
      expect(afterIds).to.not.include.members(expected);
      // others are untouched
      expect(afterIds).to.include.members(others);
    });

    it('clear (default) deletes all aggregates', async function () {
      this.timeout(300_000);
      const before = (await aggregates()).map((a) => a.id);
      expect(before, 'no aggregates to clear').to.not.be.empty;
      const run = sfPack<{ deleted: Array<{ type: string; id: string }> }>(['apex', 'coverage', 'clear'], { cwd: project });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json!.result!.deleted.map((d) => d.id).sort(), describeRun(run)).to.deep.equal([...before].sort());
      const afterIds = (await aggregates()).map((a) => a.id);
      for (const id of before) {
        expect(afterIds).to.not.include(id);
      }
    });

    it("clear -n \"O'Brien\" quotes the name (no SOQL error)", () => {
      const run = sfPack<{ deleted: unknown[] }>(['apex', 'coverage', 'clear', '-n', "O'Brien"], { cwd: project });
      expect(run.status, describeRun(run)).to.equal(0);
      expect(run.json?.result?.deleted, describeRun(run)).to.deep.equal([]);
    });

    after(async () => {
      if (reportPath) {
        await fs.rm(reportPath, { force: true });
      }
    });
  });
});

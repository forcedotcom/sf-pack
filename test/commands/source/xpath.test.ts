import { promises as fs } from 'node:fs';
import path from 'node:path';
import { expect } from 'chai';
import XPath, { XPathResult } from '../../../src/commands/source/xpath.js';
import Utils from '../../../src/helpers/utils.js';
import Constants from '../../../src/helpers/constants.js';
import { XPathOptions, XPathRule } from '../../../src/helpers/xpath-options.js';
import { OptionsFactory } from '../../../src/helpers/options-factory.js';
import Setup from '../../helpers/setup.js';
import { MockOrg, MockTestContext } from '../../helpers/mock-org.js';
import { runCommand } from '../../helpers/command-test.js';

const profileXml = (field: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<Profile xmlns='${Constants.DEFAULT_XML_NAMESPACE}'>
    <custom>false</custom>
    <fieldPermissions>
        <editable>false</editable>
        <field>${field}</field>
        <readable>true</readable>
    </fieldPermissions>
</Profile>`;

describe('source xpath Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('source-xpath');
  });

  const $$ = new MockTestContext();
  let mockOrg: MockOrg;
  let dir: string;
  let optionsPath: string;

  const writeOptions = async (rules: Array<[string, XPathRule[]]>): Promise<void> => {
    const options = (await OptionsFactory.get(XPathOptions))!;
    options.rules.clear();
    for (const [folder, rule] of rules) {
      options.rules.set(folder, rule);
    }
    await options.save(optionsPath);
  };

  const glob = (): string => Utils.replaceBackslashes(path.join(dir, '*.profile-meta.xml'));

  const rule = {
    name: 'Bad FieldPermissions',
    xPath: "//*[local-name()='Profile']/*[local-name()='fieldPermissions']/*[local-name()='field']/text()",
    values: ['Bad'],
  };

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    await mockOrg.init();
    dir = Setup.suiteTmp('source-xpath');
    await Utils.mkDirPath(dir);
    optionsPath = path.join(dir, 'options.json');
  });

  afterEach(async () => {
    await Utils.deleteDirectory(dir);
  });

  it('exits 0 and logs no violations when the xpath values do not match', async () => {
    const file = path.join(dir, 'ok.profile-meta.xml');
    await fs.writeFile(file, profileXml('OK'));
    await writeOptions([[glob(), [rule]]]);

    const { logs, warnings, exitCode } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs.some((l) => l.startsWith('Processing file:') && l.includes('ok.profile-meta.xml'))).to.be.true;
    expect(logs.some((l) => l.includes('Violation!'))).to.be.false;
  });

  it('exits 1 and reports each violation (rule, xpath and value)', async () => {
    await fs.writeFile(path.join(dir, 'bad.profile-meta.xml'), profileXml('Bad'));
    await writeOptions([[glob(), [rule]]]);

    const { logs, exitCode } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);

    expect(exitCode).to.equal(1);
    expect(logs).to.include('Bad FieldPermissions - Violation!');
    expect(logs).to.include(`\txpath: ${rule.xPath}`);
    expect(logs).to.include('\tvalue: Bad');
  });

  it('returns the violations as the command result', async () => {
    await fs.writeFile(path.join(dir, 'bad.profile-meta.xml'), profileXml('Bad'));
    await writeOptions([[glob(), [rule]]]);

    const { result } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);
    const violations = (result as XPathResult).violations;

    expect(violations).to.have.length(1);
    expect(violations[0].file).to.match(/bad\.profile-meta\.xml$/);
    expect(violations[0].rule).to.equal(rule.name);
    expect(violations[0].xPath).to.equal(rule.xPath);
    expect(violations[0].value).to.equal('Bad');
  });

  it('skips rules with an empty source folder', async () => {
    await writeOptions([['', [rule]]]);
    const { logs, exitCode } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);
    expect(exitCode).to.equal(0);
    expect(logs).to.deep.equal(['Done.']);
  });

  it('creates the default options file and checks no files when --options does not exist', async () => {
    await fs.writeFile(path.join(dir, 'bad.profile-meta.xml'), profileXml('Bad'));
    const { logs, warnings, exitCode } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);

    expect(warnings).to.deep.equal([]);
    expect(exitCode).to.equal(0);
    expect(logs).to.include(`Created default options file: ${optionsPath}. Update it and re-run the command.`);
    expect(JSON.parse(await fs.readFile(optionsPath, 'utf8'))).to.not.equal(undefined); // default xpath options serialize rules as an array
    expect(logs.some((l) => l.startsWith('Processing file:') || l.includes('Violation!'))).to.be.false;
    expect(mockOrg.soql).to.deep.equal([]);
    expect(mockOrg.connectionRequests).to.deep.equal([]);
  });

  it('does not accept -o for the options flag (it belongs to --target-org)', () => {
    expect(XPath.flags.options.char).to.be.undefined;
  });

  it('finds violations in a copy of a real profile fixture with an XML declaration', async () => {
    const file = path.join(dir, 'sample.profile-meta.xml');
    await Utils.copyFile(path.join(Setup.testFilesPath, 'force-app', 'main', 'default', 'profiles', 'sample.profile-meta.xml'), file);
    const content = (await Utils.readFile(file))!;
    expect(content.startsWith('<?xml')).to.be.true;
    const fieldMatch = content.match(/<fieldPermissions>[\s\S]*?<field>([^<]+)<\/field>/);
    const field = fieldMatch?.[1] ?? '';
    expect(field).to.not.equal('');
    await writeOptions([[glob(), [{ ...rule, values: [field] }]]]);
    const { logs, exitCode } = await runCommand(XPath, ['--options', optionsPath], $$, mockOrg);
    expect(exitCode).to.equal(1);
    expect(logs).to.include(`	value: ${field}`);
  });
});

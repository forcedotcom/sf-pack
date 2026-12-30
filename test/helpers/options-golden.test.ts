import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import { OptionsBase } from '../../src/helpers/options.js';
import { OptionsFactory } from '../../src/helpers/options-factory.js';
import { DeltaOptions } from '../../src/helpers/delta-options.js';
import { EventLogOptions } from '../../src/helpers/eventlog-options.js';
import { ScaffoldOptions } from '../../src/helpers/scaffold-options.js';
import SchemaOptions from '../../src/helpers/schema-options.js';
import { TemplateOptions } from '../../src/helpers/template-options.js';
import { UnmaskOptions } from '../../src/helpers/unmask-options.js';
import { XPathOptions } from '../../src/helpers/xpath-options.js';
import Setup from './setup.js';

// The golden files are the options files written by the code before the B2 serialization refactor.
// The on-disk format must not change, so new and re-saved files must match them byte for byte.
const goldenDir = path.join('test', 'files', 'options-golden');
const types: Array<[string, new () => OptionsBase]> = [
  ['delta', DeltaOptions],
  ['eventlog', EventLogOptions],
  ['scaffold', ScaffoldOptions],
  ['schema', SchemaOptions],
  ['template', TemplateOptions],
  ['unmask', UnmaskOptions],
  ['xpath', XPathOptions],
];

// git may check the golden files out with CRLF line endings
const readText = async (filePath: string): Promise<string> => (await fs.readFile(filePath, 'utf8')).replace(/\r\n/g, '\n');

describe('Options file format (golden files)', () => {
  const suite = 'options-golden';
  beforeEach(async () => {
    await Setup.makeSuiteTmp(suite);
  });
  afterEach(async () => {
    await Setup.removeSuiteTmp(suite);
  });

  for (const [name, type] of types) {
    describe(name, () => {
      it('writes the default options file exactly as before', async () => {
        const optionsPath = Setup.suiteTmp(suite, `${name}.json`);
        await OptionsFactory.get(type, optionsPath);
        expect(await readText(optionsPath)).to.equal(await readText(path.join(goldenDir, `${name}.json`)));
      });

      it('loads the existing file and saves it back unchanged', async () => {
        const options = await OptionsFactory.get(type, path.join(goldenDir, `${name}.json`));
        expect(options).to.be.instanceOf(type);
        const optionsPath = Setup.suiteTmp(suite, `${name}.json`);
        await OptionsFactory.set(options!, optionsPath);
        expect(await readText(optionsPath)).to.equal(await readText(path.join(goldenDir, `${name}.json`)));
      });
    });
  }

  it('loads the Map values of the existing files', async () => {
    const unmask = (await OptionsFactory.get(UnmaskOptions, path.join(goldenDir, 'unmask.json')))!;
    expect(unmask.sandboxes).to.be.instanceOf(Map);
    expect(unmask.sandboxes.get('SNDBX2')).to.deep.equal(['test.user@salesforce.com.sndbx2']);

    const schema = (await OptionsFactory.get(SchemaOptions, path.join(goldenDir, 'schema.json')))!;
    expect(Array.from(schema.outputDefMap.keys())).to.deep.equal([
      'fields',
      'childRelationships',
      'recordTypeInfos',
      'validationRules',
    ]);

    const scaffold = (await OptionsFactory.get(ScaffoldOptions, path.join(goldenDir, 'scaffold.json')))!;
    expect(scaffold.excludeRules?.get('createable')).to.equal(false);

    const xpath = (await OptionsFactory.get(XPathOptions, path.join(goldenDir, 'xpath.json')))!;
    expect(xpath.rules.get('force-app/main/default/profiles/*.profile-meta.xml')).to.have.length(2);
  });
});

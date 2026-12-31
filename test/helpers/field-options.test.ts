import path from 'node:path';
import { expect } from 'chai';
import { Field } from '@jsforce/jsforce-node';
import { FieldOptions } from '../../src/helpers/field-options.js';
import Setup from '../helpers/setup.js';

class TestFieldOptions extends FieldOptions {}

const simpleName = 'template__c';
const sObjectJsonFilePath = path.join(Setup.testFilesPath, simpleName + '.json');
const templateObject = await Setup.loadDescribeSObjectResult(sObjectJsonFilePath);

describe('FieldOptions Tests', () => {
  it('Can handle null', async () => {
    const fieldOptions = new TestFieldOptions();
    await fieldOptions.loadDefaults();
    expect(fieldOptions.isExcluded(null as unknown as Field)).to.be.false;
  });

  it('Can excludeFields', async () => {
    const fieldOptions = new TestFieldOptions();
    fieldOptions.excludeRules = new Map<string, any>([['createable', false]]);
    const expectedFields = templateObject.fields.filter((field) => field.createable);
    const included = templateObject.fields.filter((field) => !fieldOptions.isExcluded(field));
    expect(included.length).to.be.greaterThan(0);
    expect(included.length).to.equal(expectedFields.length);
  });
});

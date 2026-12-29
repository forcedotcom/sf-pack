import { expect } from 'chai';
import { Field } from '@jsforce/jsforce-node';
import { SfCore } from '../../src/helpers/sf-core.js';
import Utils from '../../src/helpers/utils.js';
import Constants from '../../src/helpers/constants.js';
import Setup from './setup.js';

describe('Sf Core Tests', () => {
  describe('getPackageBase Tests', () => {
    it('Is Not Null', async () => {
      const testPackage = await SfCore.getPackageBase();
      expect(testPackage).to.have.property('Package');
    });
    it('Has Package', async () => {
      const testPackage = await SfCore.getPackageBase();
      expect(testPackage.Package.$.xmlns).to.equal(Constants.DEFAULT_XML_NAMESPACE);
    });
    it('Has Package.types', async () => {
      const testPackage = await SfCore.getPackageBase();
      expect(testPackage.Package.types).to.be.an('array');
      expect(testPackage.Package.types.length).equals(0);
    });
    it('Has Package.version', async () => {
      const testPackage = await SfCore.getPackageBase();
      expect(testPackage.Package.version).to.be.a('string');
      expect(testPackage.Package.version.length).greaterThan(0);
    });
  });

  describe('createPackage Tests', () => {
    let packMap: Map<string, string[]>;
    before(() => {
      packMap = new Map<string, string[]>();
      packMap.set('t1', ['t1m1', 't1m2', 't1m3', 't1m4']);
      packMap.set('t2', ['t2m1', 't2m2', 't2m3', 't2m4']);
    });
    it('Is Not Null', () => {
      expect(SfCore.createPackage(packMap)).to.be.instanceOf(Promise);
    });
    it('Has Package', async () => {
      const testPackage = await SfCore.createPackage(packMap);
      expect(testPackage.Package.types.map((t: { name: string[] }) => t.name[0])).to.deep.equal(['t1', 't2']);
    });
    it('Has Package.types', async () => {
      const pack = await SfCore.createPackage(packMap);
      expect(pack.Package.types).to.be.an('array');
      expect(pack.Package.types.length).equals(2);
    });
    it('Has Package.type.members', async () => {
      const pack = await SfCore.createPackage(packMap);
      expect(pack.Package.types).to.be.an('array');
      for (const type of pack.Package.types) {
        expect(type.members.length).equals(4);
      }
    });
    it('Has Package.version', async () => {
      const pack = await SfCore.createPackage(packMap);
      expect(pack.Package.version).to.be.a('string');
      expect(pack.Package.version.length).greaterThan(0);
    });
  });

  describe('minifyPackage Tests', () => {
    it('Is Not Null', () => {
      const testPackage = null;
      expect(SfCore.minifyPackage(testPackage)).is.null;
    });
    it('Removes empty types', async () => {
      const packageObj = await SfCore.getPackageBase();
      packageObj.Package.types.push({
        name: ['ApexClass'],
        members: [],
      });
      packageObj.Package.types.push({
        name: ['CustomObject'],
        members: ['MyObject__c', ''],
      });
      packageObj.Package.types.push({
        name: ['Something'],
        members: ['', null, undefined],
      });
      const minPackage = SfCore.minifyPackage(packageObj);

      expect(minPackage.Package.types).to.be.an('array');
      expect(minPackage.Package.types.length).equals(1);
      expect(minPackage.Package.types[0].name[0]).equals('CustomObject');
      expect(minPackage.Package.types[0].members.length).equals(1);
    });
  });

  describe('writePackageFile Tests', () => {
    let packMap: Map<string, string[]>;
    const packageFilePath = Setup.suiteTmp('sf-core', 'writePackageFile.xml');
    before(() => {
      packMap = new Map<string, string[]>();
      packMap.set('t1', ['t1m1', 't1m2', 't1m3', 't1m4']);
      packMap.set('t2', ['t2m1', 't2m2', 't2m3', 't2m4']);
    });
    before(async () => {
      await Setup.makeSuiteTmp('sf-core');
    });
    after(async () => {
      await Setup.removeSuiteTmp('sf-core');
    });
    it('Writes Package', async () => {
      await SfCore.writePackageFile(packMap, packageFilePath, false);
      const written = await Utils.readFile(packageFilePath);
      expect(written).to.contain('<members>t1m1</members>').and.to.contain('<name>t2</name>');
    });
    it('Writes & Appends Package', async () => {
      await SfCore.writePackageFile(packMap, packageFilePath, false);
      await SfCore.writePackageFile(packMap, packageFilePath, true);
      const written = await Utils.readFile(packageFilePath);
      expect(written).to.contain('<members>t2m4</members>');
      expect(written!.match(/<name>t1<\/name>/g)).to.have.length(1);
    });
  });

  describe('generateValue Tests', () => {
    const createField = (type: string) => {
      return ({
        name: 'test_field_name__c',
        length: 50,
        type
      } as Field);
    };
    it('Can Handle Null', () => {
      expect(SfCore.generateValue(null as unknown as Field)).is.null;
    });
    it('Can Handle Undefined', () => {
      expect(SfCore.generateValue(undefined as unknown as Field)).is.undefined;
    });
    
    it('Can Create string-like', () => {
      let typeName = 'string';
      let field = createField(typeName);
      let value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal(field.type, `failed to create: ${typeName}`);
      expect(value.length).to.be.lessThanOrEqual(field.length);

      typeName = 'anytype';
      field = createField(typeName);
      value = SfCore.generateValue(field);
      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value.length).to.be.lessThanOrEqual(field.length);

      typeName = 'encryptedstring';
      field = createField(typeName);
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value.length).to.be.lessThanOrEqual(field.length);

      typeName = 'textarea';
      field = createField(typeName);
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value.length).to.be.lessThanOrEqual(field.length);

      typeName = 'textarea1';
      field = createField(typeName);
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value.length).to.be.lessThanOrEqual(field.length);
      // textarea1 should have multiple lines
      expect(value).to.contain('\n');

    });

    it('Can Create number-ish', () => {

      let typeName = 'int';
      let field = createField(typeName);
      field.precision = 8;
      let value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);
      let strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);

      typeName = 'integer';
      field = createField(typeName);
      field.precision = 8;
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);

      strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);

      typeName = 'long';
      field = createField(typeName);
      field.precision = 10;
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);

      strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);

      typeName = 'double';
      field = createField(typeName);
      field.precision = 10;
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);

      strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);

      typeName = 'percent';
      field = createField(typeName);
      field.precision = 5;
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);

      strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);

      typeName = 'currency';
      field = createField(typeName);
      field.precision = 5;
      field.scale = 2;
      value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}`);

      strValue = value +'';
      expect(strValue.replace('.','').length).to.equal(field.precision, `failed to create: ${typeName} with correct precision => ${value}`);
    });

    const createAndTest = (typeName: string) =>{
      const field = createField(typeName);
      field.precision = 5;
      field.scale = 2;
      const value = SfCore.generateValue(field);
      
      expect(value).to.exist;
      expect(typeof value).to.equal('number', `failed to create: ${typeName}-ish`);
      const numString = '' + value;
      const parts = numString.split('.');
      expect(parts.length).to.equal(2, `failed to create: ${typeName} with scale => ${value}`);
      expect(parts[1].length).to.equal(2, `failed to create: ${typeName} with scale => ${value}`);
    }

    it('Can Create Double with Scale', () => {
      createAndTest('double');
    });
    it('Can Create percent with Scale', () => {
      createAndTest('percent');
    });
    it('Can Create Currency with Scale', () => {
      createAndTest('currency');
    });

    it('Can Create address', () => {
      const typeName = 'address';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      expect(value).to.contain('123', `failed to create: ${typeName}`);
    });

    it('Can Create boolean', () => {
      const typeName = 'boolean';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('boolean', `failed to create: ${typeName}`);
    });

    it('Can Create date-ish', () => {
      let typeName = 'date';
      let field = createField(typeName);
      let value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      expect(value).to.match(/^\d{4}-\d{2}-\d{2}$/, `Invalid ${typeName} value: ${value}`);
      expect(Number.isNaN(Date.parse(value as string)), `Date cannot be created from: ${value} (${typeName})`).to.be.false;

      typeName = 'datetime';
      field = createField(typeName);
      value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      expect(value).to.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, `Invalid ${typeName} value: ${value}`);
      expect(Number.isNaN(Date.parse(value as string)), `Date cannot be created from: ${value} (${typeName})`).to.be.false;

      typeName = 'time';
      field = createField(typeName);
      value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      expect(value).to.match(/^\d{2}:\d{2}:\d{2}$/, `Invalid ${typeName} value: ${value}`);
    });

    it('Can Create email', () => {
      const typeName = 'email';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value).to.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, `Invalid ${typeName} value: ${value}`);
    });

    it('Can Create phone', () => {
      const typeName = 'phone';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value).to.contain('555', `${typeName} value (${value}) missing '555'`);
      expect(value).to.contain('-', `${typeName} value (${value}) missing '-'`);
      expect(value).to.contain('ext', `${typeName} value (${value}) missing 'ext'`);
    });

    it('Can Handle picklist-ish without picklist values', () => {
      for (const typeName of ['picklist', 'multipicklist']) {
        const field = createField(typeName);
        expect(SfCore.generateValue(field)).to.equal(`No picklist Values for: ${field.name} (${typeName})`);
        field.picklistValues = [];
        expect(SfCore.generateValue(field)).to.equal(`No picklist Values for: ${field.name} (${typeName})`);
      }
    });

    it('Can Create picklist-ish', () => {
      const picklistObjects = [
        { 
          name: 'One',
          value: 'one',
          active: true
        },
        { 
          name: 'Two',
          value: 'two',
          active: true
        },
        { 
          name: 'Three',
          value: 'three',
          active: true
        }
      ];

      const picklistValues = ['one','two', 'three'];

      let typeName = 'picklist';
      let field = createField(typeName);
      field.picklistValues = picklistObjects;
      let value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      let values = value.split(';');
      expect(values.length).to.equal(1);
      expect(picklistValues).to.include(values[0]);

      typeName = 'multipicklist';
      field = createField(typeName);
      field.picklistValues = picklistObjects;
      value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName} type`);
      values = value.split(';');
      expect(values.length).to.be.greaterThan(1);
      for(const val of values) {
        expect(picklistValues).to.include(val);
      }
    });

    it('Can Create url', () => {
      const typeName = 'url';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(URL.canParse(value as string), `Invalid ${typeName} value: ${value}`).to.be.true;
    });

    it('Can Create id', () => {
      const typeName = 'id';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value.length).equals(18);
    });

    it('Can Create GeoLocation', () => {
      const typeName = 'location';
      const field = createField(typeName);
      const value = SfCore.generateValue(field);

      expect(value).to.exist;
      expect(typeof value).to.equal('string', `failed to create: ${typeName}`);
      expect(value).to.contain(';');
    });

    it('Can Create All?', async () => {
      const json = JSON.parse((await Utils.readFile(Setup.fieldsJsonFile))!);
      for(const fieldJSON of json.fields) {
        const field = fieldJSON as Field;
        const value = SfCore.generateValue(field);

        expect(value, `failed to create: ${field.type}`).to.exist;
      }
    });
  });
});

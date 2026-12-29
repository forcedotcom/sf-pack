import path from 'node:path';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import Utils from '../../src/helpers/utils.js';
import {
  ProfileDownload,
  ObjPermissionStructure,
  FieldPermissionStructure,
} from '../../src/helpers/profile-download.js';
import Setup from './setup.js';
import { MockOrg, MockTestContext } from './mock-org.js';

const getProfileJson = (): any => ({
  fullName: 'Admin',
  objectPermissions: [
    {
      allowCreate: true,
      allowDelete: true,
      allowEdit: true,
      allowRead: true,
      modifyAllRecords: true,
      object: 'Account',
      viewAllRecords: true,
    },
  ],
  fieldPermissions: [
    {
      editable: false,
      field: 'Account.AccountNumber',
      readable: false,
    },
  ],
  custom: true,
  userLicense: 'Salesforce',
});

const objectPermissionFromQuery = [
  new ObjPermissionStructure({
    PermissionsCreate: true,
    PermissionsDelete: true,
    PermissionsEdit: true,
    PermissionsModifyAllRecords: true,
    PermissionsRead: true,
    PermissionsViewAllRecords: true,
    SObjectType: 'Company__c',
  }),
];

const fieldPermissionsFromQuery = [
  new FieldPermissionStructure({
    Field: 'Company__c.Name__c',
    PermissionsEdit: true,
    PermissionsRead: true,
  }),
];

const objPerm = (type: string, read: boolean): any => ({
  PermissionsRead: read,
  PermissionsCreate: false,
  PermissionsEdit: false,
  PermissionsDelete: false,
  PermissionsViewAllRecords: false,
  PermissionsModifyAllRecords: false,
  SObjectType: type,
});

describe('Profile Command Tests', () => {
  after(async () => {
    await Setup.removeSuiteTmp('profile-download');
  });

  const $$ = new MockTestContext();
  const outDir = Setup.suiteTmp('profile-download');
  let mockOrg: MockOrg;
  let org: Org;

  beforeEach(async () => {
    mockOrg = new MockOrg($$);
    org = await mockOrg.init();
  });

  afterEach(async () => {
    await Utils.deleteDirectory(outDir);
  });

  describe('Get Org Profiles Tests', () => {
    it('Can Handle Nulls', async () => {
      mockOrg.onQuery(/from Profile/i, []);
      const orgProfiles = await ProfileDownload.checkOrgProfiles(org);
      expect(orgProfiles).to.be.instanceOf(Map);
      expect(orgProfiles.size).to.equal(0);
    });

    it('Maps profile names to API names', async () => {
      mockOrg.onQuery(/from Profile/i, [
        { Id: '00e1', Name: 'System Administrator' },
        { Id: '00e2', Name: 'Standard User' },
        { Id: '00e3', Name: 'Custom Profile' },
      ]);
      const orgProfiles = await ProfileDownload.checkOrgProfiles(org);
      expect(orgProfiles.get('Admin')).to.equal('00e1');
      expect(orgProfiles.get('Standard')).to.equal('00e2');
      expect(orgProfiles.get('Custom Profile')).to.equal('00e3');
      expect(mockOrg.soql[0]).to.equal('Select Id, Name from Profile');
    });

    it('Can construct', () => {
      const inst = new ProfileDownload(org, [], new Map<string, string>(), 'rootDir');
      expect(inst).to.be.instanceOf(ProfileDownload);
      expect(inst.rootDir).to.equal('rootDir');
    });
  });

  describe('Missing Objects', () => {
    it('Process missing Objects', () => {
      const getObjectPermissions = ProfileDownload.processMissingObjectPermissions(objectPermissionFromQuery, [
        'Account',
      ]);
      expect(getObjectPermissions).to.include.keys('Company__c');
    });

    it('Skips included and duplicate objects', () => {
      const dup = [...objectPermissionFromQuery, ...objectPermissionFromQuery];
      expect(ProfileDownload.processMissingObjectPermissions(dup, ['Company__c']).size).to.equal(0);
      expect(ProfileDownload.processMissingObjectPermissions(dup, []).size).to.equal(1);
    });
  });

  describe('Missing Fields', () => {
    it('Skips duplicate fields', () => {
      const dup = [...fieldPermissionsFromQuery, ...fieldPermissionsFromQuery];
      expect(ProfileDownload.processMissingFieldPermissions(dup)).to.deep.equal([
        { field: 'Company__c.Name__c', editable: true, readable: true },
      ]);
    });

    it('Process missing Fields', () => {
      const getFieldPermissions = ProfileDownload.processMissingFieldPermissions(fieldPermissionsFromQuery);
      expect(getFieldPermissions).to.be.an('array');
      expect(getFieldPermissions).to.deep.equal([{ field: 'Company__c.Name__c', editable: true, readable: true }]);
    });
  });

  describe('Write to XML files', () => {
    it(' Write to XML and store file', async () => {
      const file = path.join(outDir, 'Admin.profile-meta.xml');
      await Utils.mkDirPath(outDir);
      const json = getProfileJson();
      json.loginHours = [];
      await ProfileDownload.writeProfileToXML(json, file);
      expect(await Utils.pathExists(file)).to.be.true;
      const text = await Utils.readFile(file);
      expect(text).to.contain('<Profile');
      expect(text).to.contain('Account.AccountNumber');
      expect(text).to.not.contain('loginHours');
      const readData = await Utils.readObjectFromXmlFile(file);
      expect(readData).to.have.property('Profile');
    });
  });

  describe('Download Permissions', () => {
    it('Ignores empty profile names', async () => {
      const downloader = new ProfileDownload(org, [], new Map(), outDir);
      expect(await downloader.retrieveProfileMetaData('')).to.be.null;
      await downloader.getProfileMetaData('');
      expect(downloader.profileFilePath.size).to.equal(0);
    });

    it('Skips profiles that have no metadata', async () => {
      mockOrg.stubMetadata('read', undefined);
      const downloader = new ProfileDownload(org, ['Missing'], new Map(), outDir);
      await downloader.getProfileMetaData('Missing');
      expect(downloader.profileFilePath.size).to.equal(0);
    });

    it(' Download Permission', async () => {
      mockOrg
        .onQuery(/from Profile/i, [{ Id: '00e1', Name: 'System Administrator' }])
        .onQuery(/FROM ObjectPermissions/, [objPerm('Account', true), objPerm('Company__c', true)])
        .onQuery(/FROM FieldPermissions/, [
          { Field: 'Company__c.Name__c', PermissionsEdit: true, PermissionsRead: true },
        ])
        // metadata.read can return an array
        .stubMetadata('read', () => [getProfileJson()]);

      const orgAllProfilesMap = await ProfileDownload.checkOrgProfiles(org);
      const downloader = new ProfileDownload(org, ['Admin'], orgAllProfilesMap, outDir);
      const permissions = await downloader.downloadPermissions();
      expect(permissions).to.be.instanceOf(Map);
      expect(permissions.size).to.equal(1);

      const filePath = permissions.get('Admin');
      expect(filePath).to.equal(path.join(outDir, Utils.tempFilesPath, 'Admin.json'));
      const written = JSON.parse((await Utils.readFile(filePath!))!);
      expect(written.objectPermissions.map((o: any) => o.object)).to.deep.equal(['Account', 'Company__c']);
      expect(written.fieldPermissions).to.deep.equal([
        { field: 'Account.AccountNumber', editable: false, readable: false },
        { field: 'Company__c.Name__c', editable: true, readable: true },
      ]);

      const objQuery = mockOrg.soql.find((q) => q.includes('FROM ObjectPermissions'));
      expect(objQuery).to.contain("Parent.ProfileId='00e1'");
      const fieldQuery = mockOrg.soql.find((q) => q.includes('FROM FieldPermissions'));
      expect(fieldQuery).to.contain("SobjectType IN ('Company__c')");
      expect(fieldQuery).to.contain("Parent.ProfileId='00e1'");
    });

    it('Handles a profile with no fieldPermissions', async () => {
      const json = getProfileJson();
      delete json.fieldPermissions;
      mockOrg
        .onQuery(/FROM ObjectPermissions/, objectPermissionFromQuery)
        .onQuery(/FROM FieldPermissions/, fieldPermissionsFromQuery)
        .stubMetadata('read', json);
      const downloader = new ProfileDownload(org, ['Admin'], new Map([['Admin', '00e1']]), outDir);
      const permissions = await downloader.downloadPermissions();
      const written = JSON.parse((await Utils.readFile(permissions.get('Admin')!))!);
      expect(written.fieldPermissions).to.have.length(1);
    });

    it('Uses its own org per instance', async () => {
      const otherOrg = { getConnection: () => ({ metadata: { read: async () => ({ fullName: 'Other' }) } }) } as unknown as Org;
      mockOrg.stubMetadata('read', { fullName: 'Mine' });
      const first = new ProfileDownload(org, [], new Map(), outDir);
      const second = new ProfileDownload(otherOrg, [], new Map(), outDir);
      expect((await first.retrieveProfileMetaData('P')).fullName).to.equal('Mine');
      expect((await second.retrieveProfileMetaData('P')).fullName).to.equal('Other');
    });

    it('Cleans up the temp folder when a download fails', async () => {
      mockOrg.stubMetadata('read', () => {
        throw new Error('boom');
      });
      const downloader = new ProfileDownload(org, ['Admin'], new Map(), outDir);
      let message = '';
      try {
        await downloader.downloadPermissions();
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).to.contain('boom');
      expect(await Utils.pathExists(path.join(outDir, Utils.tempFilesPath))).to.be.false;
      expect(downloader.profileFilePath.size).to.equal(0);
    });

    it('Adds missing field permissions to fieldLevelSecurities when present', async () => {
      const json = getProfileJson();
      json.fieldLevelSecurities = [{ field: 'Account.Name', editable: true, readable: true }];
      mockOrg
        .onQuery(/FROM ObjectPermissions/, objectPermissionFromQuery)
        .onQuery(/FROM FieldPermissions/, fieldPermissionsFromQuery)
        .stubMetadata('read', json);
      const downloader = new ProfileDownload(org, ['Admin'], new Map([['Admin', '00e1']]), outDir);
      const permissions = await downloader.downloadPermissions();
      const written = JSON.parse((await Utils.readFile(permissions.get('Admin')!))!);
      expect(written.fieldLevelSecurities).to.have.length(2);
      expect(written.fieldPermissions).to.have.length(1);
    });

    it('Does not query field permissions when nothing is missing', async () => {
      mockOrg.onQuery(/FROM ObjectPermissions/, [objPerm('Account', true)]).stubMetadata('read', getProfileJson());
      const downloader = new ProfileDownload(org, ['Admin'], new Map([['Admin', '00e1']]), outDir);
      await downloader.downloadPermissions();
      expect(mockOrg.soql.filter((q) => q.includes('FieldPermissions'))).to.have.length(0);
    });
  });
});

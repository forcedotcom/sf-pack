import path from 'node:path';
import { expect } from 'chai';
import { Org } from '@salesforce/core';
import Utils from '../../../src/helpers/utils.js';
import { ProfileDownload } from '../../../src/helpers/profile-download.js';
import Setup from '../../helpers/setup.js';

// Real-org ports of the profile-download unit tests.
describe('profile-download NUTs', () => {
  let org: Org;
  before(async function () {
    org = await Setup.org();
    if (!org) {
      this.skip();
    }
  });

  it('checkOrgProfiles maps profile names to ids', async () => {
    const profiles = await ProfileDownload.checkOrgProfiles(org);
    expect(profiles).to.be.instanceOf(Map);
    expect(profiles.size).to.be.greaterThan(0);
    expect(profiles.has('Admin')).to.be.true;
  });

  it('downloadPermissions (Admin)', async () => {
    const tempPath = path.join(process.cwd(), Utils.tempFilesPath);
    try {
      const orgProfiles = await ProfileDownload.checkOrgProfiles(org);
      const downloader = new ProfileDownload(org, ['Admin'], orgProfiles, tempPath);
      const permissions = await downloader.downloadPermissions();
      expect(permissions).to.not.be.null;
      expect(permissions.size).to.be.greaterThan(0);
    } finally {
      await Utils.deleteDirectory(tempPath);
    }
  });
});

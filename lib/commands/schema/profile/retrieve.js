import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import Utils from '../../../helpers/utils.js';
import { ProfileDownload } from '../../../helpers/profile-download.js';
import SfProject from '../../../helpers/sf-project.js';
export default class ProfileRetrieve extends CommandBase {
    static description = CommandBase.messages.getMessage('schema.profile.retrieve.commandDescription');
    static examples = [
        `
    $ sf schema profile retrieve -u myOrgAlias -n "Admin,Support"
    Retrieves 5 profiles at a time. Default Path - force-app/main/default/profile `,
    ];
    static flags = {
        names: Flags.string({
            char: 'n',
            description: CommandBase.messages.getMessage('schema.profile.retrieve.names'),
            required: true,
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
        const { flags } = await this.parse(ProfileRetrieve);
        const profileList = flags.names.split(',');
        const packageDir = (await SfProject.default()).getDefaultDirectory();
        if (!packageDir || !(await Utils.pathExists(packageDir))) {
            this.raiseError('No default folder found in sf-project.json file');
        }
        const orgAllProfilesMap = await ProfileDownload.checkOrgProfiles(this.requiredOrg);
        const orgAllProfiles = [...orgAllProfilesMap.keys()];
        if (profileList.length > 5) {
            this.raiseError('Only 5 Profiles can be retrieved at once');
        }
        const notAvailableProfiles = [];
        for (const profile of profileList) {
            if (!orgAllProfiles.includes(profile)) {
                notAvailableProfiles.push(profile);
            }
        }
        if (notAvailableProfiles.length > 0) {
            this.raiseError(`Profiles not found in Org: ${notAvailableProfiles.join(',')}`);
        }
        this.UX.log('Retrieving Profiles...');
        const profileDownloader = new ProfileDownload(this.requiredOrg, profileList, orgAllProfilesMap, path.join(process.cwd()));
        // Profile Directory Path
        const profileDirPath = path.join(process.cwd(), packageDir, 'main', 'default', 'profiles');
        const profileByPath = new Map();
        for (const profileName of profileList) {
            const filePath = profileName + '.profile-meta.xml';
            await Utils.mkDirPath(path.join(profileDirPath, filePath), true);
            profileByPath.set(profileName, path.join(profileDirPath, filePath));
        }
        const profiles = await profileDownloader.downloadPermissions();
        // Write files to XML
        for (const [profileName, profileFilePath] of profiles) {
            if (!profileFilePath) {
                this.raiseError(`No downloaded file found for profile: ${profileName}`);
            }
            const profileContent = await Utils.readFile(profileFilePath);
            if (!profileContent) {
                this.raiseError(`The downloaded file for profile is empty: ${profileName}`);
            }
            const profileJson = JSON.parse(profileContent);
            this.UX.log(`Writing "${profileName}" profile to folder...`);
            const profileXmlPath = profileByPath.get(profileName);
            if (!profileXmlPath) {
                this.raiseError(`No output path found for profile: ${profileName}`);
            }
            await ProfileDownload.writeProfileToXML(profileJson, profileXmlPath);
        }
        this.UX.log(`Done. Profiles stored in folder-> ${profileDirPath}`);
        await Utils.deleteDirectory(path.join(process.cwd(), Utils.tempFilesPath));
        return { profileDirPath, profiles: profileList };
    }
}
//# sourceMappingURL=retrieve.js.map
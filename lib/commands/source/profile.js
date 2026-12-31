import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfTasks } from '../../helpers/sf-tasks.js';
import Utils from '../../helpers/utils.js';
import { SfPermission, PermissionSet } from '../../helpers/sf-permission.js';
export default class Profile extends CommandBase {
    static defaultPermissionsGlobs = [
        '**/profiles/*.profile-meta.xml',
        '**/permissionsets/*.permissionset-meta.xml',
    ];
    static description = CommandBase.messages.getMessage('source.profile.commandDescription');
    static examples = [
        `$ sf source profile -u myOrgAlias
    Compares the profile metadata files in ${Profile.defaultPermissionsGlobs.join(',')} to the specified Org to determine deployment compatibility.`,
    ];
    static flags = {
        source: Flags.directory({
            char: 'p',
            description: CommandBase.messages.getMessage('source.profile.profilePathFlagDescription', [
                Profile.defaultPermissionsGlobs.join(','),
            ]),
            required: false,
        }),
        modify: Flags.boolean({
            char: 'm',
            description: CommandBase.messages.getMessage('source.profile.modifyFlagDescription'),
            required: false,
            deprecated: { message: 'This flag has no effect and will be removed in a future release.' },
        }),
        output: Flags.directory({
            description: CommandBase.messages.getMessage('source.profile.outputFoldersFlagDescription'),
            required: false,
            deprecated: { message: 'This flag has no effect and will be removed in a future release.' },
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    permissions;
    async runInternal() {
        const { flags } = await this.parse(Profile);
        const sourceFolders = !flags.source ? Profile.defaultPermissionsGlobs : flags.source.split(',');
        this.permissions = new Map();
        let gotStandardTabs = false;
        const sourceFilePaths = new Set();
        const custObjs = [];
        for (const sourceFolder of sourceFolders) {
            if (!sourceFolder) {
                continue;
            }
            this.UX.log(`Reading metadata in: ${sourceFolder}`);
            for await (const filePath of Utils.getFiles(sourceFolder.trim())) {
                this.UX.log(`\tProcessing: ${filePath}`);
                const json = await Utils.readObjectFromXmlFile(filePath);
                if (!json.PermissionSet && !json.Profile) {
                    this.UX.log(`\tUnable to process file: ${filePath}`);
                    continue;
                }
                // Read all the CustomObject typenames PermissionSet from and add to the customObjects Set
                const permSet = PermissionSet.fromJson(filePath, json);
                if (!permSet) {
                    this.raiseError(`Unable to read permission file: ${filePath}`);
                }
                custObjs.push(...Array.from(permSet.getPermissionCollection(SfPermission.customObject)?.keys() ?? []));
                // Add to collection for update later
                sourceFilePaths.add(filePath);
            }
        }
        // Debug
        const customObjects = new Set(Utils.sortArray(custObjs));
        this.UX.log(`CustomObjects: ${[...customObjects].join(',')}`);
        // Get Objects and fields first
        const notFoundInOrg = new Set();
        let custFields = [];
        let counter = 0;
        for (const customObject of customObjects) {
            this.UX.log(`Gathering (${++counter}/${customObjects.size}) ${customObject} schema...`);
            try {
                const objMeta = await SfTasks.describeObject(this.requiredOrg, customObject);
                if (!objMeta) {
                    throw new Error(`Unable to describe ${customObject}`);
                }
                for (const field of objMeta.fields) {
                    custFields.push(`${customObject}.${field.name}`);
                }
            }
            catch (ex) {
                this.UX.log(`Error Gathering ${customObject} schema: ${ex instanceof Error ? ex.message : String(ex)}`);
                notFoundInOrg.add(customObject);
            }
        }
        custFields = Utils.sortArray(custFields);
        const customFields = new Set(custFields);
        // Debug
        this.UX.log(`CustomFields: ${[...custFields].join(',')}`);
        // Now get rest - and skip Objects & Fields
        const orgMetaDataMap = new Map();
        orgMetaDataMap.set(SfPermission.customObject, customObjects);
        orgMetaDataMap.set(SfPermission.customField, customFields);
        this.UX.log(`${SfPermission.defaultPermissionMetaTypes.join(',')}`);
        for (const permissionMetaDataType of SfPermission.defaultPermissionMetaTypes) {
            switch (permissionMetaDataType) {
                case SfPermission.customObject:
                case SfPermission.customField:
                    continue;
                default: {
                    const nameSet = new Set();
                    for await (const metaData of SfTasks.listMetadata(this.requiredOrg, permissionMetaDataType)) {
                        if (!metaData.fullName) {
                            this.UX.log(`Error No fullName field on type ${permissionMetaDataType}`);
                            continue;
                        }
                        nameSet.add(metaData.fullName);
                    }
                    orgMetaDataMap.set(permissionMetaDataType, nameSet);
                }
            }
        }
        // Now run back through Permission files and determine if anything is missing in Org
        counter = 0;
        for (const sourceFilePath of sourceFilePaths) {
            const permSetErrors = [];
            const permSetStandardTabs = [];
            this.UX.log(`Verifying (${++counter}/${sourceFilePaths.size}) ${sourceFilePath} schema...`);
            const json = await Utils.readObjectFromXmlFile(sourceFilePath);
            const permSet = PermissionSet.fromJson(sourceFilePath, json);
            if (!permSet) {
                this.raiseError(`Unable to read permission file: ${sourceFilePath}`);
            }
            for (const metadataName of SfPermission.defaultPermissionMetaTypes) {
                const permCollection = permSet.getPermissionCollection(metadataName);
                if (!permCollection) {
                    switch (metadataName) {
                        case SfPermission.profile:
                        case SfPermission.permissionSet:
                            // These items are not found in the Profile or PermissionSet XML
                            continue;
                        default:
                            permSetErrors.push(`WARNING: No Permission entries found for ${metadataName}.`);
                            break;
                    }
                    continue;
                }
                let permSetExistingNames = [];
                switch (metadataName) {
                    case SfPermission.customTab:
                        if (permSet.tabVisibilities) {
                            for (const [tabName, tabPerm] of permCollection) {
                                if (tabPerm.isStandard) {
                                    // Standard Tabs are not exposed via the Metadata API
                                    permSetStandardTabs.push(tabName);
                                    gotStandardTabs = true;
                                    continue;
                                }
                                permSetExistingNames.push(tabName);
                            }
                        }
                        break;
                    default:
                        // Layout assignments are keyed by layout + record type: de-duplicate on the layout name
                        permSetExistingNames =
                            permCollection === permSet.layoutAssignments
                                ? Array.from(new Set(Array.from(permCollection.values(), (p) => p.name)))
                                : Array.from(permCollection.keys());
                        break;
                }
                for (const permSetExistingName of permSetExistingNames) {
                    const orgTypeNames = orgMetaDataMap.get(metadataName);
                    if (!orgTypeNames?.has(permSetExistingName)) {
                        if (!notFoundInOrg.has(permSetExistingName.split('.')[0])) {
                            permSetErrors.push(`${permSetExistingName} NOT visible/found in Org.`);
                        }
                    }
                }
            }
            if (permSetStandardTabs.length > 0) {
                for (const standardTab of permSetStandardTabs) {
                    permSetErrors.push(`\t${standardTab} (*)`);
                }
            }
            if (permSetErrors.length > 0) {
                this.UX.log('Warnings & Errors:');
                for (const error of permSetErrors) {
                    this.UX.log(`\t\t${error}`);
                }
            }
            if (notFoundInOrg.size > 0) {
                this.UX.log('Objects Not Visible/Found:');
                for (const notFound of notFoundInOrg) {
                    this.UX.log(`\t\t${notFound}`);
                }
            }
        }
        if (gotStandardTabs) {
            this.UX.log('(*) WARNING: Standard Tab permissions detected.');
            this.UX.log('Salesforce does not expose Standard Tabs via the Metadata API.');
            this.UX.log(`Compatibility with '${this.orgAlias}' can only be ensured if these permissions are removed.`);
        }
        return {
            filesVerified: sourceFilePaths.size,
            customObjects: customObjects.size,
            objectsNotFoundInOrg: [...notFoundInOrg],
            hasStandardTabs: gotStandardTabs,
        };
    }
}
//# sourceMappingURL=profile.js.map
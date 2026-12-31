import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfTasks } from '../../helpers/sf-tasks.js';
import { SfPermission } from '../../helpers/sf-permission.js';
import { SfCore } from '../../helpers/sf-core.js';
import Utils from '../../helpers/utils.js';

export type PermissionsResult = { packageFile: string; types: string[] };

export default class Permissions extends CommandBase<PermissionsResult> {
  public static packageFileName = 'package-permissions.xml';
  public static description = CommandBase.messages.getMessage('package.permissions.commandDescription');

  public static examples = [
    `$ sf package permissions -u myOrgAlias
    Creates a package file (${Permissions.packageFileName}) which contains
    Profile & PermissionSet metadata related to ${SfPermission.defaultPermissionMetaTypes.join(', ')} permissions.`,
    `$ sf package permissions -u myOrgAlias -m CustomObject,CustomApplication
    Creates a package file (${Permissions.packageFileName}) which contains
    Profile & PermissionSet metadata related to CustomObject & CustomApplication permissions.`,
  ];

  public static readonly flags = {
    package: Flags.string({
      char: 'x',
      description: CommandBase.messages.getMessage('package.permissions.packageFlagDescription', [
        Permissions.packageFileName,
      ]),
    }),
    metadata: Flags.string({
      char: 'm',
      description: CommandBase.messages.getMessage('package.permissions.metadataFlagDescription', [
        SfPermission.defaultPermissionMetaTypes.join(', '),
      ]),
    }),
    namespaces: Flags.string({
      char: 'n',
      description: CommandBase.messages.getMessage('namespacesFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected metaNames!: Set<string>;
  protected namespaces!: Set<string>;
  protected packageFileName!: string;

  protected async runInternal(): Promise<PermissionsResult | undefined> {
    const { flags } = await this.parse(Permissions);

    // Gather metadata names to include
    const metaNames = Utils.sortArray(
      flags.metadata ? (flags.metadata as string).split(',') : SfPermission.defaultPermissionMetaTypes
    );
    this.metaNames = new Set(metaNames);

    // Are we including namespaces?
    this.namespaces = flags.namespaces ? new Set<string>((flags.namespaces as string).split(',')) : new Set<string>();

    this.packageFileName = flags.package || Permissions.packageFileName;

    const packageDir = path.dirname(this.packageFileName);
    if (packageDir && !(await Utils.pathExists(packageDir))) {
      this.raiseError(`The specified package folder does not exist: '${packageDir}'`);
    }

    this.UX.log(`Gathering metadata from Org: ${this.orgAlias as string}(${this.orgId as string})`);
    const describeMetadata = await SfTasks.describeMetadata(this.requiredOrg);

    if (!describeMetadata) {
      this.raiseError('Unable to describe the Org metadata.');
    }
    const describeMetadatas = new Set<any>();
    for (const metadata of describeMetadata) {
      if (this.metaNames.has(metadata.xmlName)) {
        describeMetadatas.add(metadata);
        continue;
      }

      if (metadata.childXmlNames) {
        for (const childName of metadata.childXmlNames) {
          if (this.metaNames.has(childName)) {
            // 'adopt' the childName as the xmlName to pull the child metadata
            describeMetadatas.add({ ...metadata, xmlName: childName });
          }
        }
      }
    }

    this.UX.log(`Generating: ${this.packageFileName}`);

    const metadataMap = new Map<string, string[]>();
    let counter = 0;
    for await (const entry of SfTasks.getTypesForPackage(this.requiredOrg, describeMetadatas, this.namespaces)) {
      metadataMap.set(entry.name as string, entry.members as string[]);
      this.UX.log(`Processed (${++counter}/${describeMetadatas.size}): ${entry.name as string}`);
    }
    // Write the final package
    await SfCore.writePackageFile(metadataMap, this.packageFileName);
    return { packageFile: this.packageFileName, types: Array.from(metadataMap.keys()) };
  }
}

import { CommandBase } from '../../helpers/command-base.js';
import { PermissionSet } from '../../helpers/sf-permission.js';
export type ProfileResult = {
    filesVerified: number;
    customObjects: number;
    objectsNotFoundInOrg: string[];
    hasStandardTabs: boolean;
};
export default class Profile extends CommandBase<ProfileResult> {
    static defaultPermissionsGlobs: string[];
    static description: string;
    static examples: string[];
    static readonly flags: {
        source: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        modify: import("@oclif/core/interfaces").BooleanFlag<boolean>;
        output: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected permissions: Map<string, PermissionSet>;
    protected runInternal(): Promise<ProfileResult | undefined>;
}

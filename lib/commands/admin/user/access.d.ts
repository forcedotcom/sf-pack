import { CommandBase } from '../../../helpers/command-base.js';
export type AccessResult = {
    reportPath: string;
    sheets: string[];
};
export default class Access extends CommandBase<AccessResult> {
    static description: string;
    static defaultReportPath: string;
    static examples: string[];
    static readonly flags: {
        appList: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    /**
     * Gets the PermissionSetAssignments for each app. The callbacks are invoked once with all the ids (the
     * callbacks are responsible for chunking) and the results are grouped in memory by SetupEntityId / PermissionSetId.
     */
    static getAppAccess(appMenuItems: any[], permissionSetMap: Map<string, any>, getSetupEntityAccessCallback: (items: Array<{
        id: string;
        label: string;
    }>) => Promise<any[]>, getPermissionSetAssignmentCallback: (items: Array<{
        id: string;
        label: string;
    }>) => Promise<any[]>): Promise<Map<string, any[]>>;
    private static idKey;
    private static chunk;
    protected runInternal(): Promise<AccessResult>;
}

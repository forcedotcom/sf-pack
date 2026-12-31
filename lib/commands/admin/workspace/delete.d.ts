import { CommandBase } from '../../../helpers/command-base.js';
export type WorkspaceDeleteResult = {
    deleted: string[];
    failed: Array<{
        username: string;
        error: string;
    }>;
};
export default class Delete extends CommandBase<WorkspaceDeleteResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        userList: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<WorkspaceDeleteResult>;
}

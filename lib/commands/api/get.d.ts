import { CommandBase } from '../../helpers/command-base.js';
export type ApiGetResult = {
    ids: string[];
    files: string[];
};
export default class Get extends CommandBase<ApiGetResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        metadata: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
        ids: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
        file: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        tooling: import("@oclif/core/interfaces").BooleanFlag<boolean>;
    };
    protected runInternal(): Promise<ApiGetResult>;
}

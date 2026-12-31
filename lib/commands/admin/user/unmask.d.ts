import { CommandBase } from '../../../helpers/command-base.js';
export type UnmaskResult = {
    unmasked: string[];
    failed: Array<{
        username: string;
        error: string;
    }>;
    notFound: string[];
};
export default class Unmask extends CommandBase<UnmaskResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        userList: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        options: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<UnmaskResult | undefined>;
}

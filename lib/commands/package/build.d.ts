import { CommandBase } from '../../helpers/command-base.js';
export type BuildResult = {
    message: string;
};
export default class Build extends CommandBase<BuildResult> {
    static description: string;
    static state: string;
    static hidden: boolean;
    static examples: string[];
    static readonly flags: {
        [x: string]: import("@oclif/core/interfaces").OptionFlag<import("@salesforce/core").Org, import("@oclif/core/interfaces").CustomOptions> | import("@oclif/core/interfaces").Flag<any>;
    };
    protected runInternal(): Promise<BuildResult | undefined>;
}

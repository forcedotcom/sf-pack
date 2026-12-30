import { CommandBase } from '../../helpers/command-base.js';
export type UsageResult = {
    reportPath: string;
    sheets: string[];
};
export default class Usage extends CommandBase<UsageResult> {
    static description: string;
    static defaultReportPath: string;
    static examples: string[];
    static readonly flags: {
        objects: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        namespaces: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<UsageResult | undefined>;
}

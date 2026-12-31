import { CommandBase } from '../../../helpers/command-base.js';
export type CoverageReportResult = {
    reportPath: string;
    sheets: string[];
};
export default class Report extends CommandBase<CoverageReportResult> {
    static defaultJobStatusWaitMax: number;
    static description: string;
    static defaultReportPath: string;
    static examples: string[];
    static readonly flags: {
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        wait: import("@oclif/core/interfaces").OptionFlag<number | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<CoverageReportResult>;
}

import { CommandBase } from '../../../helpers/command-base.js';
export type CoverageExecuteResult = {
    jobId: string;
    /** Tests still outstanding: 0 once completed; undefined when not waiting (-w 0) */
    remaining?: number;
};
export default class Execute extends CommandBase<CoverageExecuteResult> {
    static defaultJobStatusWaitMax: number;
    static description: string;
    static examples: string[];
    static readonly flags: {
        wait: import("@oclif/core/interfaces").OptionFlag<number | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<CoverageExecuteResult>;
}

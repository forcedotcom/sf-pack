import { CommandBase } from '../../../helpers/command-base.js';
export type CoverageClearResult = {
    deleted: Array<{
        type: string;
        id: string;
    }>;
};
export default class Clear extends CommandBase<CoverageClearResult> {
    static defaultJobStatusWaitMax: number;
    static description: string;
    static defaultMetadataTypes: string[];
    static examples: string[];
    static readonly flags: {
        metadatas: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        classOrTriggerNames: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<CoverageClearResult>;
}

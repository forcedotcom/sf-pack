import { CommandBase } from '../../helpers/command-base.js';
export type ApiQueryResult = Record<string, unknown>;
export default class Query extends CommandBase<ApiQueryResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        query: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<ApiQueryResult | undefined>;
}

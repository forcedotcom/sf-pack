import { CommandBase } from '../../helpers/command-base.js';
export type EventLogResult = {
    files: string[];
    errors: string[];
};
export default class EventLog extends CommandBase<EventLogResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        options: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<EventLogResult | undefined>;
}

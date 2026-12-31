import { CommandBase } from '../../helpers/command-base.js';
import { TemplateOptions } from '../../helpers/template-options.js';
export type TemplateResult = {
    reportPaths: string[];
};
export default class Template extends CommandBase<TemplateResult> {
    static description: string;
    static defaultReportPath: string;
    static examples: string[];
    static readonly flags: {
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        metadata: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        options: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected options: TemplateOptions;
    protected runInternal(): Promise<TemplateResult | undefined>;
}

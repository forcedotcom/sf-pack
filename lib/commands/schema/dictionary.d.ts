import { CommandBase } from '../../helpers/command-base.js';
import SchemaOptions from '../../helpers/schema-options.js';
export type DictionaryResult = {
    reportPath: string;
    sheets: string[];
};
export default class Dictionary extends CommandBase<DictionaryResult> {
    static description: string;
    static defaultReportPath: string;
    static examples: string[];
    static readonly flags: {
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        namespaces: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        options: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        tmpFile: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected options: SchemaOptions;
    protected runInternal(): Promise<DictionaryResult | undefined>;
    private writeDictionary;
    private getSortedTypeNames;
    private getDurableIds;
    private gatherType;
    private fieldDefinitionResult;
    private entityDefinitionValues;
}

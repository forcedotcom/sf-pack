import { OptionsBase } from './options.js';
export default class SchemaOptions extends OptionsBase {
    private static CURRENT_VERSION;
    excludeCustomObjectNames: string[];
    includeCustomObjectNames: string[];
    outputDefMap: Map<string, string[]>;
    excludeFieldIfTrueFilter: string | undefined;
    includeValidationRules: boolean | undefined;
    protected get currentVersion(): number;
    getDynamicCode(sheetName?: string | null): string;
    getEntityDefinitionFields(sheetName?: string | null): string[];
    getDefinitionHeaders(sheetName?: string | null): string[] | null;
    getDefinitionMap(sheetName?: string | null): Map<string, string>;
    protected deserialize(serializedOptions: string): Promise<void>;
    protected serialize(): Promise<string>;
    protected loadDefaults(): Promise<void>;
}

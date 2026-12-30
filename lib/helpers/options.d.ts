export declare class OptionsSettings {
    ignoreVersion: boolean;
}
export declare abstract class OptionsBase {
    version: number;
    private prvSettings;
    constructor(init?: Partial<OptionsBase>);
    get isCurrentVersion(): boolean;
    get settings(): OptionsSettings;
    set settings(optionSettings: OptionsSettings);
    protected get currentVersion(): number;
    load(optionsPath?: string): Promise<void>;
    save(optionsPath: string): Promise<void>;
    protected ignoreField(fieldName: string): boolean;
    protected deserialize(serializedOptionBase: string): Promise<void>;
    protected serialize(): Promise<string>;
    protected readFile(optionsPath?: string): Promise<string | null>;
    protected mapToEntries<K, V>(map: Map<K, V> | undefined): Array<[K, V]>;
    protected entriesToMap<K, V>(entries: Iterable<readonly [K, V]> | null | undefined): Map<K, V>;
    protected setCurrentVersion(): void;
    protected abstract loadDefaults(): Promise<void>;
}

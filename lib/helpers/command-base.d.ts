import { Ux, SfCommand } from '@salesforce/sf-plugins-core';
import { Messages, Org, Connection } from '@salesforce/core';
import { OptionsBase } from './options.js';
export declare class ConditionalError extends Error {
    isRethrown: boolean;
    constructor(message: string, isRethrown?: boolean);
}
export type OptionsFileCreated = {
    optionsFileCreated: string;
};
export type CommandResult<T> = T | OptionsFileCreated | undefined;
export declare abstract class CommandBase<T = void> extends SfCommand<CommandResult<T>> {
    static messages: Messages<string>;
    static targetOrgFlagName: string;
    protected static commonFlags: {
        [CommandBase.targetOrgFlagName]: import("@oclif/core/interfaces").OptionFlag<Org, import("@oclif/core/interfaces").CustomOptions>;
    };
    private static uxInst;
    org: Org | undefined;
    protected gotError: boolean;
    private optionsFileCreated;
    protected get orgAlias(): string | undefined;
    protected get orgId(): string | undefined;
    protected get connection(): Connection | undefined;
    protected get requiredOrg(): Org;
    protected get UX(): Ux;
    static readIdsFromFlagOrFile(flagValue: string): Promise<string[]>;
    run(): Promise<CommandResult<T>>;
    protected errorHandler(err: Error, throwErr?: boolean): void;
    protected loadOptionsFile<O extends OptionsBase>(type: new () => O, optionsPath: string): Promise<O | null>;
    protected resolveReportPath(reportPath: string | undefined, defaultPath: string): string;
    protected waitForApexTests(jobId: string | null, maxSeconds: number, onRemaining?: (recordCount: number) => void): Promise<void>;
    protected writeWorkbook(workbookMap: Map<string, string[][]>, reportPath: string, message?: string): void;
    protected raiseError(message: string): never;
    protected parse(options?: any, argv?: string[]): Promise<any>;
    protected abstract runInternal(): Promise<T | undefined>;
}

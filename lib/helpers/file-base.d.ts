import { CommandBase } from './command-base.js';
export type FileResult = {
    ids: string[];
    files: string[];
    errors: string[];
};
export type FileActionResult = {
    id?: string;
    isError: boolean;
    code?: number | string;
    body?: unknown;
};
export declare abstract class FileBase extends CommandBase<FileResult> {
    static readonly: undefined;
    static readonly flags: {
        records: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
        columns: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        filespath: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        allornothing: import("@oclif/core/interfaces").BooleanFlag<boolean>;
        metadata: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected flags: any;
    protected metadataInfo: any;
    protected errors: string[];
    protected ids: string[];
    protected files: string[];
    protected counter: number;
    protected records: string;
    protected columns: string[] | null;
    protected filesPath: string | null;
    protected metadataType: string;
    protected metadataName: string;
    protected failureMessage: string;
    protected runInternal(): Promise<FileResult | undefined>;
    protected preRun(): Promise<any>;
    protected parseFlags(): Promise<void>;
    protected abstract doFileAction(record: object): Promise<FileActionResult | null>;
}

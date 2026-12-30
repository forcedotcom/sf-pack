import { FileActionResult, FileBase } from '../../../helpers/file-base.js';
export default class Post extends FileBase {
    static description: string;
    static examples: string[];
    static readonly flags: {
        records: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
        columns: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        filespath: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        allornothing: import("@oclif/core/interfaces").BooleanFlag<boolean>;
        metadata: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected doFileAction(recordRaw: object): Promise<FileActionResult | null>;
    protected postFile(objectName: string, objectRecord: any): Promise<FileActionResult>;
    protected sanitizeRecord(rawRecord: object, columns: string[] | null): any;
}

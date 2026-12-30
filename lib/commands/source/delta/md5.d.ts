import { CommandBase } from '../../../helpers/command-base.js';
import { DeltaResult } from '../../../helpers/delta-command.js';
import { Delta } from '../../../helpers/delta-provider.js';
import { DeltaOptions } from '../../../helpers/delta-options.js';
export type Md5Result = DeltaResult;
export default class Md5 extends CommandBase<Md5Result> {
    static description: string;
    static examples: string[];
    static md5DeltaProvider: {
        new (): {
            deltaLineToken: string;
            name: string;
            deltas: Map<string, any>;
            processDeltaLine(deltaLine: string): void;
            getMessage(name: string): string;
            diff(source: string): AsyncGenerator<Delta, any, any>;
            deltaOptions: DeltaOptions;
            logFilePath: string | undefined;
            debugLog: ((message: string) => void) | undefined;
            isConsoleQuiet: boolean;
            run(deltaOptions: DeltaOptions): Promise<any>;
            readEntries(entriesFile: string): AsyncGenerator<string, void, void>;
            diffWithForce(source: string, forceSet: Set<string>): AsyncGenerator<Delta, void, void>;
            loadDeltaFile(deltaFilePath?: string): Promise<void>;
            logMessage(message: string, includeConsole?: boolean): Promise<void>;
            validateDeltaOptions(deltaOptions: DeltaOptions): Promise<string | null>;
        };
        deltaTypeKind: {
            NONE: string;
            A: string;
            M: string;
            D: string;
        };
        readonly PAIRED_METADATA_SUFFIXES: string[];
        getFullCopyPath(filePath: string, fullCopyDirNames: string[], allowFullCopyPathWithExt?: boolean): string | null;
        isSiblingName(fileName: string, deltaFileName: string): boolean;
        getMetadataPair(filePath: string): string[] | null;
    };
    static readonly flags: any;
    protected name: string;
    protected deltas: Map<string, string>;
    protected runInternal(): Promise<Md5Result | undefined>;
}

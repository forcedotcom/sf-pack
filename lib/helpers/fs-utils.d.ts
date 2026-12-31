export declare enum IOItem {
    File = "File",
    Folder = "Folder",
    Both = "Both",
    Unknown = "Unknown"
}
export declare class FsUtils {
    static ReadFileBase64EncodingOption: {
        encoding: string;
    };
    static tempFilesPath: string;
    static getFiles(folderPath: string, isRecursive?: boolean): AsyncGenerator<string, void, void>;
    static getFolders(folderPath: string, isRecursive?: boolean): AsyncGenerator<string, void, void>;
    static replaceBackslashes(pathWithBackslashes: string): string;
    static getItems(rootPath: string, itemKind: IOItem, isRecursive?: boolean, depth?: number): AsyncGenerator<string, void, void>;
    static readFileLines(filePath: string): AsyncGenerator<string, void, void>;
    static readFile(filePath: string, options?: any): Promise<string | null>;
    static pathExists(pathToCheck: string): Promise<boolean>;
    static getPathStat(pathToCheck: string): Promise<any>;
    static getPathKind(pathToCheck: string): Promise<IOItem>;
    static isENOENT(err: any): boolean;
    static mkDirPath(destination: string, hasFileName?: boolean): Promise<void>;
    static copyFile(source: string, destination: string): Promise<void>;
    static deleteFile(filePath: string): Promise<boolean>;
    static setCwd(newCwdPath: string): string | undefined;
    static deleteDirectory(dirPath: string, recursive?: boolean): Promise<boolean>;
    static writeFile(filePath: string, contents: any): Promise<void>;
    static normalizePath(filePath: string): string;
    /**
     * True when filePath is the source itself or is located below it.
     * Compares path segments, so 'force-app2/x' is not under 'force-app'.
     */
    static isUnder(filePath: string, source: string): boolean;
    static getMIMEType(filename: string): string;
}

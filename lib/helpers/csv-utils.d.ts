import { Options as CsvOptions } from 'csv-stringify';
export declare class DefaultOptions implements CsvOptions {
    quoted: boolean;
    record_delimiter: string;
}
export declare class CsvUtils {
    static parseDelimitedLine(delimitedLine: string, delimiter?: string, wrapperChars?: string[], skipChars?: string[]): string[] | undefined;
    static parseCSVFile(csvFilePath: string, delimiter?: string, wrapperChars?: string[]): AsyncGenerator<any, void, void>;
    static writeCSVFile(csvFilePath: string, data: any[][], csvOptions?: CsvOptions): Promise<void>;
}

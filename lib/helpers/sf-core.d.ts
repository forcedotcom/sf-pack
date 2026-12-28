import { BuilderOptions } from 'xml2js';
import { Field } from '@jsforce/jsforce-node';
export declare class SfCore {
    static ASTERIX: string;
    static MAIN: string;
    static DEFAULT: string;
    static EMAIL_TEMPLATE_XML_NAME: string;
    static jsonSpaces: number;
    static ignoreFieldTypes: string[];
    static getPackageBase(version?: string | null): Promise<any>;
    static createPackage(packageTypes: Map<string, string[]>, version?: string | null): Promise<any>;
    static minifyPackage(packageObj: any): any;
    static writePackageFile(metadataMap: Map<string, string[]>, packageFilePath: string, append?: boolean, xmlOptions?: BuilderOptions): Promise<void>;
    static generateValue(field: Field): any;
}

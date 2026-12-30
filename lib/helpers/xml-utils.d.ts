import * as xml2js from 'xml2js';
export declare class XmlUtils {
    static defaultXmlOptions: xml2js.BuilderOptions;
    static selectXPath(xml: string, xPaths: string[]): Map<string, string[] | null> | undefined;
    static writeObjectToXml(metadata: any, xmlOptions?: xml2js.BuilderOptions): string | undefined;
    static writeObjectToXmlFile(filePath: string, metadata: any, xmlOptions?: xml2js.BuilderOptions): Promise<string | undefined>;
    static readObjectFromXmlFile(filePath: string, xmlOptions?: xml2js.ParserOptions): Promise<any>;
    static parseObjectFromXml(xml: string, xmlOptions?: xml2js.ParserOptions): Promise<any>;
}

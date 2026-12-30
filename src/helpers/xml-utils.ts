import { promises as fs } from 'node:fs';
import { DOMParser, MIME_TYPE } from '@xmldom/xmldom';
import * as xpath from 'xpath';
import * as xml2js from 'xml2js';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';

export class XmlUtils {
  public static defaultXmlOptions: xml2js.BuilderOptions = {
    renderOpts: { pretty: true, indent: '    ', newline: '\n' },
    xmldec: { version: '1.0', encoding: 'UTF-8' },
  };

  public static selectXPath(xml: string, xPaths: string[]): Map<string, string[] | null> | undefined {
    if (xml && xPaths && xPaths.length !== 0) {
      const results = new Map<string, string[] | null>();
      const doc = new DOMParser().parseFromString(xml, MIME_TYPE.XML_TEXT);
  
      for (const xp of xPaths) {
        if (!xp) {
          results.set(xp, null);
          continue;
        }
        // @ts-expect-error missing Node properties are not needed
        const nodes: SelectReturnType = xpath.select(xp, doc);
  
        if (!nodes || nodes.length === 0) {
          results.set(xp, null);
          continue;
        }
        const values: string[] = [];
        for (const node of nodes) {
          values.push(node.toLocaleString() as string);
        }
        results.set(xp, values);
      }
      return results;  
    }
  }

  public static writeObjectToXml(metadata: any, xmlOptions?: xml2js.BuilderOptions): string | undefined {
    if (!metadata) {
      return;
    }
    const options = xmlOptions ?? XmlUtils.defaultXmlOptions;
    let xml: string = new xml2js.Builder(options).buildObject(metadata);

    xml += Constants.DEFAULT_XML_EOF;
    return xml;
  }

  public static async writeObjectToXmlFile(filePath: string, metadata: any, xmlOptions?: xml2js.BuilderOptions): Promise<string | undefined> {
    if (!filePath || !metadata) {
      return;
    }
    await FsUtils.mkDirPath(filePath, true);
    const xml = XmlUtils.writeObjectToXml(metadata, xmlOptions);
    await FsUtils.writeFile(filePath, xml);

    return filePath;
  }

  public static async readObjectFromXmlFile(filePath: string, xmlOptions?: xml2js.ParserOptions): Promise<any> {
    if (!filePath) {
      return null;
    }
    const xmlString = await fs.readFile(filePath, { encoding: Constants.DEFAULT_XML_ENCODING });
    const obj = await XmlUtils.parseObjectFromXml(xmlString, xmlOptions);
    return obj;
  }

  public static async parseObjectFromXml(xml: string, xmlOptions?: xml2js.ParserOptions): Promise<any> {
    if (!xml) {
      return null;
    }
    const options = xmlOptions ?? XmlUtils.defaultXmlOptions;
    const result: object = await new xml2js.Parser(options).parseStringPromise(xml);
    return result;
  }
}

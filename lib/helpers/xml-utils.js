import { promises as fs } from 'node:fs';
import { DOMParser, MIME_TYPE } from '@xmldom/xmldom';
import * as xpath from 'xpath';
import * as xml2js from 'xml2js';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';
export class XmlUtils {
    static defaultXmlOptions = {
        renderOpts: { pretty: true, indent: '    ', newline: '\n' },
        xmldec: { version: '1.0', encoding: 'UTF-8' },
    };
    static selectXPath(xml, xPaths) {
        if (xml && xPaths && xPaths.length !== 0) {
            const results = new Map();
            const doc = new DOMParser().parseFromString(xml, MIME_TYPE.XML_TEXT);
            for (const xp of xPaths) {
                if (!xp) {
                    results.set(xp, null);
                    continue;
                }
                // @ts-expect-error missing Node properties are not needed
                const nodes = xpath.select(xp, doc);
                if (!nodes || nodes.length === 0) {
                    results.set(xp, null);
                    continue;
                }
                const values = [];
                for (const node of nodes) {
                    values.push(node.toLocaleString());
                }
                results.set(xp, values);
            }
            return results;
        }
    }
    static writeObjectToXml(metadata, xmlOptions) {
        if (!metadata) {
            return;
        }
        const options = xmlOptions ?? XmlUtils.defaultXmlOptions;
        let xml = new xml2js.Builder(options).buildObject(metadata);
        xml += Constants.DEFAULT_XML_EOF;
        return xml;
    }
    static async writeObjectToXmlFile(filePath, metadata, xmlOptions) {
        if (!filePath || !metadata) {
            return;
        }
        await FsUtils.mkDirPath(filePath, true);
        const xml = XmlUtils.writeObjectToXml(metadata, xmlOptions);
        await FsUtils.writeFile(filePath, xml);
        return filePath;
    }
    static async readObjectFromXmlFile(filePath, xmlOptions) {
        if (!filePath) {
            return null;
        }
        const xmlString = await fs.readFile(filePath, { encoding: Constants.DEFAULT_XML_ENCODING });
        const obj = await XmlUtils.parseObjectFromXml(xmlString, xmlOptions);
        return obj;
    }
    static async parseObjectFromXml(xml, xmlOptions) {
        if (!xml) {
            return null;
        }
        const options = xmlOptions ?? XmlUtils.defaultXmlOptions;
        const result = await new xml2js.Parser(options).parseStringPromise(xml);
        return result;
    }
}
//# sourceMappingURL=xml-utils.js.map
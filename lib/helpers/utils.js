import { FsUtils, IOItem } from './fs-utils.js';
import { XmlUtils } from './xml-utils.js';
import { CsvUtils, DefaultOptions } from './csv-utils.js';
export { IOItem, DefaultOptions };
export default class Utils {
    static getFiles = FsUtils.getFiles.bind(FsUtils);
    static getFolders = FsUtils.getFolders.bind(FsUtils);
    static getItems = FsUtils.getItems.bind(FsUtils);
    static replaceBackslashes = FsUtils.replaceBackslashes.bind(FsUtils);
    static readFileLines = FsUtils.readFileLines.bind(FsUtils);
    static readFile = FsUtils.readFile.bind(FsUtils);
    static pathExists = FsUtils.pathExists.bind(FsUtils);
    static getPathStat = FsUtils.getPathStat.bind(FsUtils);
    static getPathKind = FsUtils.getPathKind.bind(FsUtils);
    static isENOENT = FsUtils.isENOENT.bind(FsUtils);
    static mkDirPath = FsUtils.mkDirPath.bind(FsUtils);
    static copyFile = FsUtils.copyFile.bind(FsUtils);
    static deleteFile = FsUtils.deleteFile.bind(FsUtils);
    static deleteDirectory = FsUtils.deleteDirectory.bind(FsUtils);
    static writeFile = FsUtils.writeFile.bind(FsUtils);
    static setCwd = FsUtils.setCwd.bind(FsUtils);
    static normalizePath = FsUtils.normalizePath.bind(FsUtils);
    static isUnder = FsUtils.isUnder.bind(FsUtils);
    static getMIMEType = FsUtils.getMIMEType.bind(FsUtils);
    static selectXPath = XmlUtils.selectXPath.bind(XmlUtils);
    static writeObjectToXml = XmlUtils.writeObjectToXml.bind(XmlUtils);
    static writeObjectToXmlFile = XmlUtils.writeObjectToXmlFile.bind(XmlUtils);
    static readObjectFromXmlFile = XmlUtils.readObjectFromXmlFile.bind(XmlUtils);
    static parseObjectFromXml = XmlUtils.parseObjectFromXml.bind(XmlUtils);
    static parseDelimitedLine = CsvUtils.parseDelimitedLine.bind(CsvUtils);
    static parseCSVFile = CsvUtils.parseCSVFile.bind(CsvUtils);
    static writeCSVFile = CsvUtils.writeCSVFile.bind(CsvUtils);
    static get ReadFileBase64EncodingOption() { return FsUtils.ReadFileBase64EncodingOption; }
    static get tempFilesPath() { return FsUtils.tempFilesPath; }
    static get defaultXmlOptions() { return XmlUtils.defaultXmlOptions; }
    static set ReadFileBase64EncodingOption(value) { FsUtils.ReadFileBase64EncodingOption = value; }
    static set tempFilesPath(value) { FsUtils.tempFilesPath = value; }
    static set defaultXmlOptions(value) { XmlUtils.defaultXmlOptions = value; }
    static sortArray(array) {
        if (array) {
            array.sort((a, b) => {
                if (typeof a === 'number') {
                    return a - b;
                }
                else {
                    return a.localeCompare(b, 'en', { sensitivity: 'base' });
                }
            });
        }
        return array;
    }
    static async sleep(sleepMilliseconds = 1000) {
        if (!sleepMilliseconds || sleepMilliseconds <= 0) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, sleepMilliseconds));
    }
    static unmaskEmail(email, mask = '.invalid') {
        if (!email) {
            return;
        }
        if (!email.includes(mask)) {
            return email;
        }
        return email.split(mask).join('');
    }
}
//# sourceMappingURL=utils.js.map
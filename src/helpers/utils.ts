import { FsUtils, IOItem } from './fs-utils.js';
import { XmlUtils } from './xml-utils.js';
import { CsvUtils, DefaultOptions } from './csv-utils.js';

export { IOItem, DefaultOptions };

export default class Utils {
  public static getFiles = FsUtils.getFiles.bind(FsUtils);
  public static getFolders = FsUtils.getFolders.bind(FsUtils);
  public static getItems = FsUtils.getItems.bind(FsUtils);
  public static replaceBackslashes = FsUtils.replaceBackslashes.bind(FsUtils);
  public static readFileLines = FsUtils.readFileLines.bind(FsUtils);
  public static readFile = FsUtils.readFile.bind(FsUtils);
  public static pathExists = FsUtils.pathExists.bind(FsUtils);
  public static getPathStat = FsUtils.getPathStat.bind(FsUtils);
  public static getPathKind = FsUtils.getPathKind.bind(FsUtils);
  public static isENOENT = FsUtils.isENOENT.bind(FsUtils);
  public static mkDirPath = FsUtils.mkDirPath.bind(FsUtils);
  public static copyFile = FsUtils.copyFile.bind(FsUtils);
  public static deleteFile = FsUtils.deleteFile.bind(FsUtils);
  public static deleteDirectory = FsUtils.deleteDirectory.bind(FsUtils);
  public static writeFile = FsUtils.writeFile.bind(FsUtils);
  public static setCwd = FsUtils.setCwd.bind(FsUtils);
  public static normalizePath = FsUtils.normalizePath.bind(FsUtils);
  public static isUnder = FsUtils.isUnder.bind(FsUtils);
  public static getMIMEType = FsUtils.getMIMEType.bind(FsUtils);
  public static selectXPath = XmlUtils.selectXPath.bind(XmlUtils);
  public static writeObjectToXml = XmlUtils.writeObjectToXml.bind(XmlUtils);
  public static writeObjectToXmlFile = XmlUtils.writeObjectToXmlFile.bind(XmlUtils);
  public static readObjectFromXmlFile = XmlUtils.readObjectFromXmlFile.bind(XmlUtils);
  public static parseObjectFromXml = XmlUtils.parseObjectFromXml.bind(XmlUtils);
  public static parseDelimitedLine = CsvUtils.parseDelimitedLine.bind(CsvUtils);
  public static parseCSVFile = CsvUtils.parseCSVFile.bind(CsvUtils);
  public static writeCSVFile = CsvUtils.writeCSVFile.bind(CsvUtils);

  public static get ReadFileBase64EncodingOption(): typeof FsUtils.ReadFileBase64EncodingOption { return FsUtils.ReadFileBase64EncodingOption; }
  public static get tempFilesPath(): string { return FsUtils.tempFilesPath; }
  public static get defaultXmlOptions(): typeof XmlUtils.defaultXmlOptions { return XmlUtils.defaultXmlOptions; }
  public static set ReadFileBase64EncodingOption(value: typeof FsUtils.ReadFileBase64EncodingOption) { FsUtils.ReadFileBase64EncodingOption = value; }
  public static set tempFilesPath(value: string) { FsUtils.tempFilesPath = value; }
  public static set defaultXmlOptions(value: typeof XmlUtils.defaultXmlOptions) { XmlUtils.defaultXmlOptions = value; }

  public static sortArray(array: any[]): any[] {
    if (array) {
      array.sort((a: any, b: any): number => {
        if (typeof a === 'number') {
          return a - b;
        } else {
          return a.localeCompare(b, 'en', { sensitivity: 'base' }) as number;
        }
      });
    }
    return array;
  }



  public static async sleep(sleepMilliseconds = 1000): Promise<void> {
    if (!sleepMilliseconds || sleepMilliseconds <= 0) {
      return;
    }
    
    await new Promise((resolve) => setTimeout(resolve, sleepMilliseconds));
  }

  public static unmaskEmail(email: string, mask = '.invalid'): string | undefined {
    if (!email) {
      return;
    }
    if (!email.includes(mask)) {
      return email;
    }
    return email.split(mask).join('');
  }
}

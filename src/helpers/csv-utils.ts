import { createWriteStream } from 'node:fs';
import { Options as CsvOptions, stringify } from 'csv-stringify';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';

export class DefaultOptions implements CsvOptions {
  public quoted = true;
  // eslint-disable-next-line camelcase
  public record_delimiter = Constants.CR + Constants.LF;
}

export class CsvUtils {
  public static parseDelimitedLine(
    delimitedLine: string,
    delimiter = ',',
    wrapperChars = Constants.DEFAULT_CSV_TEXT_WRAPPERS,
    skipChars = [Constants.EOL, Constants.CR, Constants.LF]
  ): string[] | undefined {
    if (delimitedLine === null) {
      return;
    }
    const parts: string[] = [];
    let part: string = null as any;
    let inWrapper = false;
    const addPart = function (ch: string): string {
      part = part ? part + ch : ch;
      return part;
    };
    let lastChar: string = null as any;
    const chars = Array.from(delimitedLine);
    for (let index = 0; index < chars.length; index++) {
      lastChar = chars[index];
      if (skipChars.includes(lastChar)) {
        continue;
      }
      if (lastChar === delimiter) {
        if (inWrapper) {
          addPart(lastChar);
        } else {
          // insert a blank string if part is null
          parts.push(part);
          part = null as any;
        }
        continue;
      }
      // is this part wrapped? (i.e. "this is wrapped, because it has the delimiter")
      if (wrapperChars.includes(lastChar)) {
        // A doubled wrapper inside a wrapped part is an escaped wrapper (RFC 4180)
        if (inWrapper && chars[index + 1] === lastChar) {
          addPart(lastChar);
          index++;
          continue;
        }
        inWrapper = !inWrapper;
        if (part === null) {
          part = '';
        }
        continue;
      }
      addPart(lastChar);
    }
    // do we have a trailing part?
    if (part || lastChar === delimiter) {
      parts.push(part);
    }
    return parts;
  }

  public static async *parseCSVFile(
    csvFilePath: string,
    delimiter = ',',
    wrapperChars = Constants.DEFAULT_CSV_TEXT_WRAPPERS
  ): AsyncGenerator<any, void, void> {
    if (csvFilePath === null) {
      return;
    }

    let headers: string[] = null as any;

    // Note: records are read line by line, so a quoted field that contains a line break is not supported.
    for await (const line of FsUtils.readFileLines(csvFilePath)) {
      // Excel (and others) write a UTF-8 BOM that would otherwise become part of the first header
      const parts = CsvUtils.parseDelimitedLine(headers ? line : line.replace(/^\uFEFF/, ''), delimiter, wrapperChars);
      if (!parts) {
        continue;
      }
      if (!headers) {
        headers = parts;
        continue;
      }
      const csvObj: Record<string, string | null> = {};
      for (let index = 0; index < headers.length; index++) {
        const header = headers[index];
        csvObj[header] = index < parts.length ? parts[index] : null;
      }
      yield csvObj;
    }
  }

  public static async writeCSVFile(csvFilePath: string, data: any[][], csvOptions: CsvOptions = new DefaultOptions()): Promise<void> {
    if(csvFilePath && data && data.length !== 0) {
      return new Promise((resolve, reject) => {
        stringify(data, csvOptions, (err, output) => {
          if (err) {
            reject(err);
            return;
          }
          const writeStream = createWriteStream(csvFilePath);
          writeStream.on('error', reject);
          // Resolve only once all data has been flushed to the file
          writeStream.on('finish', () => resolve());
          writeStream.end(output);
        });
      });
    }
  }
}

import { createWriteStream } from 'node:fs';
import { stringify } from 'csv-stringify';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';
export class DefaultOptions {
    quoted = true;
    // eslint-disable-next-line camelcase
    record_delimiter = Constants.CR + Constants.LF;
}
export class CsvUtils {
    static parseDelimitedLine(delimitedLine, delimiter = ',', wrapperChars = Constants.DEFAULT_CSV_TEXT_WRAPPERS, skipChars = [Constants.EOL, Constants.CR, Constants.LF]) {
        if (delimitedLine === null) {
            return;
        }
        const parts = [];
        let part = null;
        let inWrapper = false;
        const addPart = function (ch) {
            part = part ? part + ch : ch;
            return part;
        };
        let lastChar = null;
        const chars = Array.from(delimitedLine);
        for (let index = 0; index < chars.length; index++) {
            lastChar = chars[index];
            if (skipChars.includes(lastChar)) {
                continue;
            }
            if (lastChar === delimiter) {
                if (inWrapper) {
                    addPart(lastChar);
                }
                else {
                    // insert a blank string if part is null
                    parts.push(part);
                    part = null;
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
    static async *parseCSVFile(csvFilePath, delimiter = ',', wrapperChars = Constants.DEFAULT_CSV_TEXT_WRAPPERS) {
        if (csvFilePath === null) {
            return;
        }
        let headers = null;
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
            const csvObj = {};
            for (let index = 0; index < headers.length; index++) {
                const header = headers[index];
                csvObj[header] = index < parts.length ? parts[index] : null;
            }
            yield csvObj;
        }
    }
    static async writeCSVFile(csvFilePath, data, csvOptions = new DefaultOptions()) {
        if (csvFilePath && data && data.length !== 0) {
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
//# sourceMappingURL=csv-utils.js.map
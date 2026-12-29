import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createReadStream } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import mime from 'mime-types';
import { DOMParser, MIME_TYPE } from '@xmldom/xmldom';
import * as xpath from 'xpath';
import * as xml2js from 'xml2js';
import { glob } from 'glob';
import { stringify } from 'csv-stringify';
import bent from 'bent';
import Constants from './constants.js';
export const NO_CONTENT_CODE = 204;
export class DefaultOptions {
    quoted = true;
    // eslint-disable-next-line camelcase
    record_delimiter = Constants.CR + Constants.LF;
}
export var RestAction;
(function (RestAction) {
    RestAction["GET"] = "GET";
    RestAction["PUT"] = "PUT";
    RestAction["POST"] = "POST";
    RestAction["DELETE"] = "DELETE";
    RestAction["PATCH"] = "PATCH";
})(RestAction || (RestAction = {}));
// Maximum number of redirects getRestResult will follow
export const MAX_REDIRECTS = 5;
// Default transport: the only code that knows about bent
export const bentTransport = async (action, url, data, headers, validStatusCodes) => {
    try {
        const response = await bent(action.toString(), (headers ?? {}), ...validStatusCodes)(url, action === RestAction.GET ? undefined : data);
        const isNoContent = response.statusCode === NO_CONTENT_CODE;
        return {
            statusCode: response.statusCode,
            headers: response.headers,
            body: isNoContent ? undefined : Buffer.from((await response.arrayBuffer())),
        };
    }
    catch (err) {
        const statusError = err;
        // Keep the error payload (i.e. [{errorCode, message}]) - the status text alone is not helpful.
        // Redirects are reported as errors by bent, but their body is of no interest.
        let body;
        if (statusError.arrayBuffer && !Constants.HTTP_STATUS_REDIRECT.includes(statusError.statusCode)) {
            try {
                body = Buffer.from(await statusError.arrayBuffer());
            }
            catch {
                // The body could not be read; fall back to the status text
            }
        }
        return {
            statusCode: statusError.statusCode,
            headers: statusError.headers,
            body,
            errorMessage: statusError.message,
        };
    }
};
export var IOItem;
(function (IOItem) {
    IOItem["File"] = "File";
    IOItem["Folder"] = "Folder";
    IOItem["Both"] = "Both";
    IOItem["Unknown"] = "Unknown";
})(IOItem || (IOItem = {}));
export class RestResult {
    id;
    code;
    body;
    isError = false;
    contentType;
    isBinary = false;
    headers;
    // The HTTP status text of an error (i.e. 'Bad Request')
    statusMessage;
    get isRedirect() {
        for (const statusCode of Constants.HTTP_STATUS_REDIRECT) {
            if (this.code === statusCode) {
                return true;
            }
        }
        return false;
    }
    get redirectUrl() {
        return this.isRedirect ? this.headers?.location : undefined;
    }
    throw() {
        const error = this.getError();
        if (error) {
            throw error;
        }
    }
    getContent() {
        return this.getError() || this.body || this.id;
    }
    getError() {
        if (!this.isError) {
            return undefined;
        }
        const bodyText = JSON.stringify(this.body);
        // Include the status text when the body carries more than just the status text
        const status = this.statusMessage && this.statusMessage !== this.body ? ` ${this.statusMessage}:` : '';
        return new Error(`(${String(this.code)})${status} ${bodyText}`);
    }
}
// Parses the payload by content type
const parseBody = (response, result) => {
    const body = response.body ?? Buffer.alloc(0);
    const contentType = response.headers?.[Constants.HEADERS_CONTENT_TYPE];
    const typeParts = contentType?.split('/') ?? [];
    const mainType = typeParts[0];
    const subType = typeParts.length > 1 ? typeParts[1].split(';')[0] : null;
    switch (mainType) {
        case 'application':
        case 'image':
        case 'audio':
        case 'video':
            if (subType === 'json') {
                result.body = JSON.parse(body.toString('utf8'));
            }
            else {
                result.body = body;
                result.isBinary = true;
            }
            break;
        case 'text':
            result.body = body.toString('utf8');
            break;
        default:
            result.body = JSON.parse(body.toString('utf8'));
            break;
    }
};
export default class Utils {
    // Tests replace this to fake HTTP calls
    static httpTransport = bentTransport;
    static ReadFileBase64EncodingOption = { encoding: 'base64' };
    static tempFilesPath = 'Processing_AcuPack_Temp_DoNotUse';
    static defaultXmlOptions = {
        renderOpts: { pretty: true, indent: '    ', newline: '\n' },
        xmldec: { version: '1.0', encoding: 'UTF-8' },
    };
    static async *getFiles(folderPath, isRecursive = true) {
        if (!folderPath) {
            return;
        }
        for await (const item of Utils.getItems(folderPath, IOItem.File, isRecursive)) {
            yield item;
        }
    }
    static async *getFolders(folderPath, isRecursive = true) {
        for await (const item of Utils.getItems(folderPath, IOItem.Folder, isRecursive)) {
            yield item;
        }
    }
    static replaceBackslashes(pathWithBackslashes) {
        return pathWithBackslashes.replace(/\\/g, '/');
    }
    static async *getItems(rootPath, itemKind, isRecursive = true, depth = 0) {
        if (!rootPath) {
            return;
        }
        let fileItems;
        // If we have a wildcarded path - lets use glob
        const isGlob = glob.hasMagic(rootPath);
        if (isGlob) {
            // Globs should be specific so just return
            // glob ONLY works with forward slashes...sigh
            // glob does not guarantee result order (it varies by platform/filesystem) - sort for deterministic output
            fileItems = (await glob(Utils.replaceBackslashes(rootPath))).sort();
            for (const filePath of fileItems) {
                yield Utils.normalizePath(filePath);
            }
            return;
        }
        const stats = await Utils.getPathStat(rootPath);
        if (!stats) {
            return;
        }
        if (stats.isFile()) {
            if (itemKind !== IOItem.Folder) {
                yield rootPath;
            }
            // Nothing else to do
            return;
        }
        // Are we recursive or just starting at the root folder
        if (isRecursive || depth === 0) {
            depth++;
            const subItems = await fs.readdir(rootPath);
            const folderNames = new Set();
            for (const subItem of subItems) {
                const subItemPath = path.join(rootPath, subItem);
                const subStats = await Utils.getPathStat(subItemPath);
                if (subStats) {
                    if (subStats.isFile()) {
                        if (itemKind !== IOItem.Folder) {
                            yield Utils.normalizePath(subItemPath);
                        }
                        continue;
                    }
                    // We are on a folder again
                    if (itemKind !== IOItem.File) {
                        // don't return duplicate folders
                        if (!folderNames.has(subItemPath)) {
                            folderNames.add(subItemPath);
                            yield Utils.normalizePath(subItemPath);
                        }
                    }
                    if (isRecursive) {
                        for await (const subFilePath of Utils.getItems(subItemPath, itemKind, isRecursive, depth)) {
                            yield subFilePath;
                        }
                    }
                }
            }
        }
    }
    static async *readFileLines(filePath) {
        if (!(await Utils.pathExists(filePath))) {
            return;
        }
        const rl = createInterface({
            input: createReadStream(filePath),
            // Note: we use the crlfDelay option to recognize all instances of CR LF
            // ('\r\n') in input.txt as a single line break.
            crlfDelay: Infinity,
        });
        // Walk the file
        for await (const line of rl) {
            yield line;
        }
    }
    static async readFile(filePath, options) {
        if (!filePath || !(await Utils.pathExists(filePath))) {
            return null;
        }
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        return (await fs.readFile(filePath, options)).toString();
    }
    static async pathExists(pathToCheck) {
        if (!pathToCheck) {
            return false;
        }
        try {
            await fs.access(pathToCheck);
            return true;
        }
        catch (err) {
            if (!Utils.isENOENT(err)) {
                throw err;
            }
            return false;
        }
    }
    static async getPathStat(pathToCheck) {
        const result = !pathToCheck || !(await Utils.pathExists(pathToCheck)) ? null : await fs.stat(pathToCheck);
        return result;
    }
    static async getPathKind(pathToCheck) {
        const stats = await Utils.getPathStat(pathToCheck);
        if (!stats) {
            return IOItem.Unknown;
        }
        if (stats.isFile()) {
            return IOItem.File;
        }
        else if (stats.isDirectory()) {
            return IOItem.Folder;
        }
        else {
            return IOItem.Unknown;
        }
    }
    static isENOENT(err) {
        return err?.code === Constants.ENOENT;
    }
    static async mkDirPath(destination, hasFileName = false) {
        if (!destination) {
            return;
        }
        await fs.mkdir(hasFileName ? path.dirname(destination) : destination, { recursive: true });
    }
    static async copyFile(source, destination) {
        if (!source || !destination) {
            return;
        }
        try {
            await Utils.mkDirPath(destination, true);
            await fs.copyFile(source, destination);
        }
        catch (err) {
            if (Utils.isENOENT(err)) {
                /* eslint-disable-next-line no-console */
                console.log(`${source} not found.`);
            }
            else {
                throw err;
            }
        }
    }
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
    static async deleteFile(filePath) {
        if (!filePath || (await Utils.getPathKind(filePath)) !== IOItem.File) {
            return false;
        }
        await fs.unlink(filePath);
        return true;
    }
    static async sleep(sleepMilliseconds = 1000) {
        if (!sleepMilliseconds || sleepMilliseconds <= 0) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, sleepMilliseconds));
    }
    static getFieldValue(record, fieldName = 'id', mustHaveValue = false) {
        if (!record) {
            return null;
        }
        const value = typeof record === 'string' ? record : record[fieldName];
        if (mustHaveValue && !value) {
            throw new Error(`Required Field: ${fieldName} not found in record: ${JSON.stringify(record)}.`);
        }
        return !value ? null : value;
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
    static writeObjectToXml(metadata, xmlOptions) {
        if (!metadata) {
            return;
        }
        const options = xmlOptions ?? Utils.defaultXmlOptions;
        let xml = new xml2js.Builder(options).buildObject(metadata);
        xml += Constants.DEFAULT_XML_EOF;
        return xml;
    }
    static async writeObjectToXmlFile(filePath, metadata, xmlOptions) {
        if (!filePath || !metadata) {
            return;
        }
        await Utils.mkDirPath(filePath, true);
        const xml = Utils.writeObjectToXml(metadata, xmlOptions);
        await Utils.writeFile(filePath, xml);
        return filePath;
    }
    static async readObjectFromXmlFile(filePath, xmlOptions) {
        if (!filePath) {
            return null;
        }
        const xmlString = await fs.readFile(filePath, { encoding: Constants.DEFAULT_XML_ENCODING });
        const obj = await this.parseObjectFromXml(xmlString, xmlOptions);
        return obj;
    }
    static async parseObjectFromXml(xml, xmlOptions) {
        if (!xml) {
            return null;
        }
        const options = xmlOptions ?? Utils.defaultXmlOptions;
        const result = await new xml2js.Parser(options).parseStringPromise(xml);
        return result;
    }
    static setCwd(newCwdPath) {
        if (!newCwdPath) {
            return;
        }
        const currentCwd = path.resolve(process.cwd());
        const newCwd = path.resolve(newCwdPath);
        if (currentCwd !== newCwd) {
            process.chdir(newCwdPath);
        }
        return currentCwd;
    }
    static async deleteDirectory(dirPath, recursive = true) {
        if (!dirPath || (await Utils.getPathKind(dirPath)) !== IOItem.Folder) {
            return false;
        }
        await fs.rm(dirPath, { recursive });
        return true;
    }
    static async writeFile(filePath, contents) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        await fs.writeFile(filePath, contents);
    }
    static async getRestResult(action, url, parameter, headers, validStatusCodes, isFollowRedirects = true) {
        if (!action || !url) {
            return;
        }
        // GET requests never carry a body
        const body = action === RestAction.GET ? undefined : parameter;
        const originalOrigin = Utils.getOrigin(url);
        let result;
        let tempUrl = url;
        let redirects = 0;
        for (;;) {
            // Only send the credentials to the origin that was originally requested
            const requestHeaders = Utils.getOrigin(tempUrl) === originalOrigin ? headers : Utils.stripAuthHeaders(headers);
            const response = await Utils.httpTransport(action, tempUrl, body, requestHeaders, validStatusCodes || [200]);
            result = Utils.toRestResult(response);
            if (!isFollowRedirects || !result.isRedirect || !result.redirectUrl) {
                break;
            }
            if (++redirects > MAX_REDIRECTS) {
                throw new Error(`Too many redirects (more than ${MAX_REDIRECTS}) while requesting ${url}`);
            }
            // The location may be relative
            tempUrl = Utils.isAbsoluteUrl(result.redirectUrl) ? result.redirectUrl : new URL(result.redirectUrl, tempUrl).toString();
        }
        return result;
    }
    static toRestResult(response) {
        const result = new RestResult();
        result.headers = response.headers;
        result.code = response.statusCode;
        if (response.errorMessage !== undefined) {
            result.isError = true;
            result.statusMessage = response.errorMessage;
            result.body = response.errorMessage;
            // Keep the error payload (i.e. [{errorCode, message}]) when there is one
            if (response.body && response.body.length > 0 && !result.isRedirect) {
                try {
                    parseBody(response, result);
                }
                catch {
                    result.body = response.body.toString('utf8');
                }
            }
            return result;
        }
        // Do we have content?
        if (result.code === NO_CONTENT_CODE) {
            return result;
        }
        // Read payload
        try {
            parseBody(response, result);
        }
        catch (err) {
            result.isError = true;
            result.body = err.message;
        }
        return result;
    }
    static normalizePath(filePath) {
        let newFilePath = filePath;
        if (newFilePath) {
            newFilePath = path.normalize(newFilePath);
            const regEx = new RegExp(path.sep === '\\' ? '/' : '\\\\', 'g');
            newFilePath = newFilePath.replace(regEx, path.sep);
        }
        return newFilePath;
    }
    /**
     * True when filePath is the source itself or is located below it.
     * Compares path segments, so 'force-app2/x' is not under 'force-app'.
     */
    static isUnder(filePath, source) {
        if (!filePath || !source) {
            return false;
        }
        const relative = path.relative(path.resolve(source), path.resolve(filePath));
        return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    }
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
        for await (const line of this.readFileLines(csvFilePath)) {
            // Excel (and others) write a UTF-8 BOM that would otherwise become part of the first header
            const parts = this.parseDelimitedLine(headers ? line : line.replace(/^\uFEFF/, ''), delimiter, wrapperChars);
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
    static getMIMEType(filename) {
        return mime.lookup(filename);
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
    static isAbsoluteUrl(url) {
        return URL.canParse(url);
    }
    static getOrigin(url) {
        try {
            return new URL(url).origin;
        }
        catch {
            return url;
        }
    }
    // Removes the headers that identify the caller/host (case insensitive)
    static stripAuthHeaders(headers) {
        if (!headers) {
            return headers;
        }
        const stripped = {};
        for (const [key, value] of Object.entries(headers)) {
            if (!['authorization', 'host'].includes(key.toLowerCase())) {
                stripped[key] = value;
            }
        }
        return stripped;
    }
}
//# sourceMappingURL=utils.js.map
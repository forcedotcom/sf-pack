import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import mime from 'mime-types';
import { glob } from 'glob';
import Constants from './constants.js';
export var IOItem;
(function (IOItem) {
    IOItem["File"] = "File";
    IOItem["Folder"] = "Folder";
    IOItem["Both"] = "Both";
    IOItem["Unknown"] = "Unknown";
})(IOItem || (IOItem = {}));
export class FsUtils {
    static ReadFileBase64EncodingOption = { encoding: 'base64' };
    static tempFilesPath = 'Processing_AcuPack_Temp_DoNotUse';
    static async *getFiles(folderPath, isRecursive = true) {
        if (!folderPath) {
            return;
        }
        for await (const item of FsUtils.getItems(folderPath, IOItem.File, isRecursive)) {
            yield item;
        }
    }
    static async *getFolders(folderPath, isRecursive = true) {
        for await (const item of FsUtils.getItems(folderPath, IOItem.Folder, isRecursive)) {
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
            fileItems = (await glob(FsUtils.replaceBackslashes(rootPath))).sort();
            for (const filePath of fileItems) {
                yield FsUtils.normalizePath(filePath);
            }
            return;
        }
        const stats = await FsUtils.getPathStat(rootPath);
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
                const subStats = await FsUtils.getPathStat(subItemPath);
                if (subStats) {
                    if (subStats.isFile()) {
                        if (itemKind !== IOItem.Folder) {
                            yield FsUtils.normalizePath(subItemPath);
                        }
                        continue;
                    }
                    // We are on a folder again
                    if (itemKind !== IOItem.File) {
                        // don't return duplicate folders
                        if (!folderNames.has(subItemPath)) {
                            folderNames.add(subItemPath);
                            yield FsUtils.normalizePath(subItemPath);
                        }
                    }
                    if (isRecursive) {
                        for await (const subFilePath of FsUtils.getItems(subItemPath, itemKind, isRecursive, depth)) {
                            yield subFilePath;
                        }
                    }
                }
            }
        }
    }
    static async *readFileLines(filePath) {
        if (!(await FsUtils.pathExists(filePath))) {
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
        if (!filePath || !(await FsUtils.pathExists(filePath))) {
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
            if (!FsUtils.isENOENT(err)) {
                throw err;
            }
            return false;
        }
    }
    static async getPathStat(pathToCheck) {
        const result = !pathToCheck || !(await FsUtils.pathExists(pathToCheck)) ? null : await fs.stat(pathToCheck);
        return result;
    }
    static async getPathKind(pathToCheck) {
        const stats = await FsUtils.getPathStat(pathToCheck);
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
            await FsUtils.mkDirPath(destination, true);
            await fs.copyFile(source, destination);
        }
        catch (err) {
            if (FsUtils.isENOENT(err)) {
                /* eslint-disable-next-line no-console */
                console.log(`${source} not found.`);
            }
            else {
                throw err;
            }
        }
    }
    static async deleteFile(filePath) {
        if (!filePath || (await FsUtils.getPathKind(filePath)) !== IOItem.File) {
            return false;
        }
        await fs.unlink(filePath);
        return true;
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
        if (!dirPath || (await FsUtils.getPathKind(dirPath)) !== IOItem.Folder) {
            return false;
        }
        await fs.rm(dirPath, { recursive });
        return true;
    }
    static async writeFile(filePath, contents) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        await fs.writeFile(filePath, contents);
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
    static getMIMEType(filename) {
        return mime.lookup(filename);
    }
}
//# sourceMappingURL=fs-utils.js.map
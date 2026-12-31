import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import mime from 'mime-types';
import { glob } from 'glob';
import Constants from './constants.js';

export enum IOItem {
  File = 'File',
  Folder = 'Folder',
  Both = 'Both',
  Unknown = 'Unknown',
}

export class FsUtils {
  public static ReadFileBase64EncodingOption = { encoding: 'base64' };

  public static tempFilesPath = 'Processing_AcuPack_Temp_DoNotUse';

  public static async *getFiles(folderPath: string, isRecursive = true): AsyncGenerator<string, void, void> {
    if (!folderPath) {
      return;
    }
    for await (const item of FsUtils.getItems(folderPath, IOItem.File, isRecursive)) {
      yield item;
    }
  }

  public static async *getFolders(folderPath: string, isRecursive = true): AsyncGenerator<string, void, void> {
    for await (const item of FsUtils.getItems(folderPath, IOItem.Folder, isRecursive)) {
      yield item;
    }
  }

  public static replaceBackslashes(pathWithBackslashes: string): string {
    return pathWithBackslashes.replace(/\\/g, '/');
  }

  public static async *getItems(
    rootPath: string,
    itemKind: IOItem,
    isRecursive = true,
    depth = 0
  ): AsyncGenerator<string, void, void> {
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

  public static async *readFileLines(filePath: string): AsyncGenerator<string, void, void> {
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

  public static async readFile(filePath: string, options?: any): Promise<string|null> {
    if (!filePath || !(await FsUtils.pathExists(filePath))) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    return (await fs.readFile(filePath, options)).toString();
  }

  public static async pathExists(pathToCheck: string): Promise<boolean> {
    if (!pathToCheck) {
      return false;
    }
    try {
      await fs.access(pathToCheck);
      return true;
    } catch (err) {
      if (!FsUtils.isENOENT(err)) {
        throw err;
      }
      return false;
    }
  }

  public static async getPathStat(pathToCheck: string): Promise<any> {
    const result = !pathToCheck || !(await FsUtils.pathExists(pathToCheck)) ? null : await fs.stat(pathToCheck);
    return result;
  }

  public static async getPathKind(pathToCheck: string): Promise<IOItem> {
    const stats = await FsUtils.getPathStat(pathToCheck);
    if (!stats) {
      return IOItem.Unknown;
    }
    if (stats.isFile()) {
      return IOItem.File;
    } else if (stats.isDirectory()) {
      return IOItem.Folder;
    } else {
      return IOItem.Unknown;
    }
  }

  public static isENOENT(err: any): boolean {
    return err?.code === Constants.ENOENT;
  }

  public static async mkDirPath(destination: string, hasFileName = false): Promise<void> {
    if (!destination) {
      return;
    }
    await fs.mkdir(hasFileName ? path.dirname(destination) : destination, { recursive: true });
  }

  public static async copyFile(source: string, destination: string): Promise<void> {
    if (!source || !destination) {
      return;
    }
    try {
      await FsUtils.mkDirPath(destination, true);
      await fs.copyFile(source, destination);
    } catch (err) {
      if (FsUtils.isENOENT(err)) {
        /* eslint-disable-next-line no-console */
        console.log(`${source} not found.`);
      } else {
        throw err;
      }
    }
  }

  public static async deleteFile(filePath: string): Promise<boolean> {
    if (!filePath || (await FsUtils.getPathKind(filePath)) !== IOItem.File) {
      return false;
    }
    await fs.unlink(filePath);
    return true;
  }

  public static setCwd(newCwdPath: string): string | undefined{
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

  public static async deleteDirectory(dirPath: string, recursive = true): Promise<boolean> {
    if (!dirPath || (await FsUtils.getPathKind(dirPath)) !== IOItem.Folder) {
      return false;
    }
    await fs.rm(dirPath, { recursive });
    return true;
  }

  public static async writeFile(filePath: string, contents: any): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    await fs.writeFile(filePath, contents);
  }

  public static normalizePath(filePath: string): string {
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
  public static isUnder(filePath: string, source: string): boolean {
    if (!filePath || !source) {
      return false;
    }
    const relative = path.relative(path.resolve(source), path.resolve(filePath));
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  }

  public static getMIMEType(filename: string): string {
    return mime.lookup(filename) as string;
  }
}

import path from 'node:path';
import { promises as fs } from 'node:fs';
import Utils from './utils.js';
import { DeltaOptions } from './delta-options.js';
import Constants from './constants.js';
import SchemaUtils from './schema-utils.js';
export class Delta {
    deltaKind;
    deltaFile;
    constructor(deltaKind, deltaFile) {
        this.deltaKind = deltaKind;
        this.deltaFile = deltaFile;
    }
}
export class DeltaProvider {
    static deltaTypeKind = {
        NONE: 'NONE',
        A: 'A',
        M: 'M',
        D: 'D',
    };
    // Exact Name.suffix + Name.suffix-meta.xml pairs for Apex and CRM Analytics.
    // Longest suffixes first so a shorter suffix cannot match the tail of a longer one.
    static PAIRED_METADATA_SUFFIXES = [
        'component',
        'trigger',
        'wcomp',
        'wdash',
        'wlens',
        'page',
        'wdpr',
        'cls',
        'wdf',
    ];
    deltaOptions = new DeltaOptions();
    logFilePath;
    // Receives the non-console log lines when no log file is configured
    debugLog;
    // No console output (e.g. with --json, where stdout must be only the JSON)
    isConsoleQuiet = false;
    static getFullCopyPath(filePath, fullCopyDirNames, allowFullCopyPathWithExt = false) {
        let fullCopyPath = '';
        let gotFullCopyPath = false;
        if (filePath && fullCopyDirNames) {
            const pathParts = filePath.split(path.sep);
            for (const pathPart of pathParts) {
                if (gotFullCopyPath) {
                    // This will avoid returning a full file path when the file is
                    // the metdata file for an experience bundle - we only want the filename
                    const newPathPart = pathPart.endsWith(Constants.METADATA_FILE_SUFFIX) ? pathPart.split('.')[0] : pathPart;
                    fullCopyPath += newPathPart + path.sep;
                    break;
                }
                fullCopyPath += pathPart + path.sep;
                if (!gotFullCopyPath && fullCopyDirNames.includes(pathPart)) {
                    gotFullCopyPath = true;
                    continue;
                }
            }
        }
        // A full copy path should not have a file ext - its a directory
        // NOTE: a directory *could* be names with an ext so we provide the argument switch
        return gotFullCopyPath && (allowFullCopyPathWithExt || !path.extname(fullCopyPath)) ? fullCopyPath : null;
    }
    // Does a sibling file name belong to the delta file's base name? ('Foo.cls' -> 'Foo.cls', 'Foo.cls-meta.xml' but not 'Foo.Bar.cls')
    static isSiblingName(fileName, deltaFileName) {
        const base = SchemaUtils.getMetadataBaseName(deltaFileName);
        if (!base) {
            // no base name (i.e. a dotfile) - only the file itself matches
            return fileName === deltaFileName;
        }
        const prefix = `${base}.`;
        if (!fileName.startsWith(prefix)) {
            return false;
        }
        return /^[^.]+(-meta\.xml)?$/.test(fileName.slice(prefix.length));
    }
    static getMetadataPair(filePath) {
        if (!filePath) {
            return null;
        }
        const normalized = Utils.normalizePath(filePath);
        for (const suffix of DeltaProvider.PAIRED_METADATA_SUFFIXES) {
            const extension = `.${suffix}`;
            const metaSuffix = `${extension}${Constants.METADATA_FILE_SUFFIX}`;
            if (normalized.endsWith(metaSuffix)) {
                return [normalized.slice(0, -Constants.METADATA_FILE_SUFFIX.length), normalized];
            }
            if (normalized.endsWith(extension)) {
                return [normalized, `${normalized}${Constants.METADATA_FILE_SUFFIX}`];
            }
        }
        return null;
    }
    async run(deltaOptions) {
        if (!deltaOptions) {
            throw new Error('No DeltaOptions specified.');
        }
        else {
            this.deltaOptions = deltaOptions;
            this.deltaOptions.normalize();
        }
        // Reset log file
        if (this.logFilePath) {
            await Utils.deleteFile(this.logFilePath);
        }
        const metrics = {
            Copy: 0,
            Del: 0,
            None: 0,
            Ign: 0,
        };
        try {
            // Validate flags/options
            const result = await this.validateDeltaOptions(deltaOptions);
            if (result) {
                await this.logMessage(`Invalid Command Options: ${result}`, true);
                return metrics;
            }
            // Make sure all the paths are normalized (windows vs linux)
            const source = deltaOptions.source;
            const destination = deltaOptions.destination;
            const deleteReportFile = deltaOptions.deleteReportFile;
            const forceFile = deltaOptions.forceFile;
            const ignoreFile = deltaOptions.ignoreFile;
            const isDryRun = deltaOptions.isDryRun;
            const ignoreSet = new Set();
            const forceSet = new Set();
            const copiedSet = new Set();
            const alreadyLogged = new Set();
            // Each folder is listed once per run
            const listings = new Map();
            const listFiles = async (dir, isRecursive) => {
                const key = `${isRecursive ? 'r' : 'f'}|${dir}`;
                let files = listings.get(key);
                if (!files) {
                    files = [];
                    for await (const filePath of Utils.getFiles(dir, isRecursive)) {
                        files.push(filePath);
                    }
                    listings.set(key, files);
                }
                return files;
            };
            const logAlreadyCopied = async (filePath) => {
                if (!alreadyLogged.has(filePath)) {
                    alreadyLogged.add(filePath);
                    await this.logMessage(`Already Copied ${filePath} - skipping`);
                }
            };
            const toDestination = (filePath) => path.join(destination, path.relative(source, filePath));
            // No destination? no need to continue
            if (!destination) {
                await this.logMessage('No destination defined - nothing to do.');
                return metrics;
            }
            // Create Deleted Report File
            // A dry run never touches the report
            if (deleteReportFile && destination && !isDryRun) {
                try {
                    // Reset the report
                    await Utils.deleteFile(deleteReportFile);
                }
                catch (err) {
                    if (!Utils.isENOENT(err)) {
                        await this.logMessage(`Unable to delete old report: ${err.message}.`);
                    }
                }
            }
            if (ignoreFile) {
                await this.logMessage('Ignore Set:');
                for await (const entry of this.readEntries(ignoreFile)) {
                    // Entries that no longer exist (deleted files) must match too
                    ignoreSet.add(entry);
                    for await (const filePath of Utils.getFiles(entry)) {
                        ignoreSet.add(Utils.normalizePath(filePath));
                        await this.logMessage(`\t${filePath}`);
                    }
                }
            }
            if (isDryRun) {
                await this.logMessage(`Begin DRY-RUN Diff (${this.name})`);
            }
            else {
                await this.logMessage(`Begin Diff (${this.name})`);
            }
            // try and load the delta file
            await this.loadDeltaFile();
            if (forceFile) {
                // Forced files (that exist) are always treated as added files
                for await (const entry of this.readEntries(forceFile)) {
                    for await (const filePath of Utils.getFiles(entry)) {
                        forceSet.add(Utils.normalizePath(filePath));
                    }
                }
            }
            await this.logMessage(`Scanning folder: ${source}.`, true);
            let reportFolderCreated = false;
            for await (const delta of this.diffWithForce(source, forceSet)) {
                const deltaKind = delta.deltaKind;
                const deltaFile = delta.deltaFile;
                if (ignoreSet.has(deltaFile)) {
                    await this.logMessage(`Delta (${deltaKind}) ignored: ${deltaFile}`, true);
                    metrics.Ign++;
                    continue;
                }
                // Determine the action
                switch (deltaKind) {
                    // [D]eleted files
                    case DeltaProvider.deltaTypeKind.D:
                        await this.logMessage(`DELETED File: ${deltaFile}`);
                        if (deleteReportFile && !isDryRun) {
                            if (!reportFolderCreated) {
                                await Utils.mkDirPath(deleteReportFile, true);
                                reportFolderCreated = true;
                            }
                            await fs.appendFile(deleteReportFile, deltaFile + Constants.EOL);
                        }
                        metrics.Del++;
                        break;
                    // [A]dded & [M]odified files
                    case DeltaProvider.deltaTypeKind.A:
                    case DeltaProvider.deltaTypeKind.M: {
                        // A change to either file includes the exact content file and its -meta.xml.
                        const metadataPair = DeltaProvider.getMetadataPair(deltaFile);
                        if (metadataPair) {
                            for (const pairedFile of metadataPair) {
                                if (copiedSet.has(pairedFile)) {
                                    continue;
                                }
                                if (ignoreSet.has(pairedFile)) {
                                    await this.logMessage(`Delta (${deltaKind}) ignored metadata pair file: ${pairedFile}`, true);
                                    metrics.Ign++;
                                    continue;
                                }
                                if (!(await Utils.pathExists(pairedFile))) {
                                    continue;
                                }
                                const pairedDest = toDestination(pairedFile);
                                if (!isDryRun) {
                                    await Utils.copyFile(pairedFile, pairedDest);
                                }
                                await this.logMessage(`Delta (${deltaKind}) auto-included metadata pair file: ${pairedDest}`);
                                metrics.Copy++;
                                copiedSet.add(pairedFile);
                            }
                        }
                        // If the file is a botVersion, we must ensure the parent bot file is included
                        if (deltaFile.endsWith('.botVersion-meta.xml')) {
                            const botDir = path.dirname(deltaFile);
                            const botName = path.basename(botDir);
                            const anchorFile = path.join(botDir, `${botName}.bot-meta.xml`);
                            if (ignoreSet.has(anchorFile)) {
                                await this.logMessage(`Delta (${deltaKind}) ignored Bot anchor: ${anchorFile}`, true);
                                metrics.Ign++;
                            }
                            else if (!copiedSet.has(anchorFile) && await Utils.pathExists(anchorFile)) {
                                const anchorDest = toDestination(anchorFile);
                                if (!isDryRun) {
                                    await Utils.copyFile(anchorFile, anchorDest);
                                }
                                await this.logMessage(`Delta (${deltaKind}) auto-included Bot anchor: ${anchorDest}`);
                                metrics.Copy++;
                                copiedSet.add(anchorFile);
                            }
                        }
                        // check the source folder for associated files.
                        const fullCopyPath = DeltaProvider.getFullCopyPath(deltaFile, deltaOptions.fullCopyDirNames);
                        const dirName = fullCopyPath ?? path.dirname(deltaFile);
                        const deltaFileName = path.basename(deltaFile);
                        for (const filePath of await listFiles(dirName, fullCopyPath != null)) {
                            // have we already processed this file?
                            if (copiedSet.has(filePath)) {
                                await logAlreadyCopied(filePath);
                                continue;
                            }
                            if ((fullCopyPath !== null && filePath.startsWith(fullCopyPath)) ||
                                DeltaProvider.isSiblingName(path.basename(filePath), deltaFileName)) {
                                // are we ignoring this file?
                                if (ignoreSet.has(filePath)) {
                                    await this.logMessage(`Delta (${deltaKind}) ignored: ${filePath}`, true);
                                    metrics.Ign++;
                                }
                                else {
                                    const destinationPath = toDestination(filePath);
                                    if (!isDryRun) {
                                        await Utils.copyFile(filePath, destinationPath);
                                    }
                                    await this.logMessage(`Delta (${deltaKind}) found: ${destinationPath}`);
                                    metrics.Copy++;
                                    copiedSet.add(filePath);
                                }
                            }
                        }
                        // Sometimes the meta-data files can be located in the parent dir (staticresources, documents, experiences)
                        // so let's check there
                        const parentDirName = path.dirname(dirName);
                        const deltaParentBaseName = `${path.basename(dirName)}.`;
                        for (const parentFilePath of await listFiles(parentDirName, false)) {
                            // have we already processed this file?
                            if (copiedSet.has(parentFilePath)) {
                                await logAlreadyCopied(parentFilePath);
                                continue;
                            }
                            const parentFileName = path.basename(parentFilePath);
                            if (parentFileName.startsWith(deltaParentBaseName) &&
                                parentFileName.endsWith(Constants.METADATA_FILE_SUFFIX) &&
                                /^[^.]+-meta\.xml$/.test(parentFileName.slice(deltaParentBaseName.length))) {
                                // are we ignoring this file?
                                if (ignoreSet.has(parentFilePath)) {
                                    await this.logMessage(`Delta (${deltaKind}) ignored: ${parentFilePath}`, true);
                                    metrics.Ign++;
                                    continue;
                                }
                                const destinationPath = toDestination(parentFilePath);
                                if (!isDryRun) {
                                    await Utils.copyFile(parentFilePath, destinationPath);
                                }
                                await this.logMessage(`Delta (${deltaKind}) found: ${destinationPath}`);
                                metrics.Copy++;
                                copiedSet.add(parentFilePath);
                            }
                        }
                        break;
                    }
                    case DeltaProvider.deltaTypeKind.NONE:
                        await this.logMessage(`Delta (${deltaKind}): ${deltaFile}`);
                        metrics.None++;
                        break;
                    default:
                        await this.logMessage(`WARNING: Unknown Delta (${deltaKind}): ${deltaFile}`);
                }
            }
        }
        catch (err) {
            const error = err;
            await this.logMessage(`Delta failed: ${error?.message ?? String(err)}`, true);
            if (error?.stack) {
                await this.logMessage(error.stack);
            }
            // Let the command report the failure (non-zero exit code)
            throw err;
        }
        finally {
            await this.logMessage(`Metrics: ${JSON.stringify(metrics)}`, true);
        }
        return metrics;
    }
    // Trimmed, normalized, non-blank lines of a force/ignore file
    async *readEntries(entriesFile) {
        for await (const line of Utils.readFileLines(entriesFile)) {
            const entry = line?.trim();
            if (entry) {
                yield Utils.normalizePath(entry);
            }
        }
    }
    // Forced files that exist are reported as Added, whatever the provider found (or didn't find) for them.
    async *diffWithForce(source, forceSet) {
        const seen = new Set();
        for await (const delta of this.diff(source)) {
            if (forceSet.has(delta.deltaFile)) {
                // a forced file the provider reports as deleted stays deleted
                seen.add(delta.deltaFile);
            }
            if (forceSet.has(delta.deltaFile) && delta.deltaKind !== DeltaProvider.deltaTypeKind.D) {
                await this.logMessage(`Forced: ${delta.deltaFile}`);
                yield new Delta(DeltaProvider.deltaTypeKind.A, delta.deltaFile);
            }
            else {
                yield delta;
            }
        }
        for (const forcedFile of forceSet) {
            if (!seen.has(forcedFile) && Utils.isUnder(forcedFile, source)) {
                await this.logMessage(`Forced: ${forcedFile}`);
                yield new Delta(DeltaProvider.deltaTypeKind.A, forcedFile);
            }
        }
    }
    async loadDeltaFile(deltaFilePath) {
        // only load the hash once
        deltaFilePath = deltaFilePath ? Utils.normalizePath(deltaFilePath) : this.deltaOptions.deltaFilePath;
        if (deltaFilePath && this.deltas.size === 0) {
            await this.logMessage(`Loading delta file: ${deltaFilePath}`);
            for await (const line of Utils.readFileLines(deltaFilePath)) {
                if (!line?.trim()) {
                    continue;
                }
                if (!line.includes(this.deltaLineToken)) {
                    await this.logMessage(`Skipping invalid line: ${line}`, true);
                    continue;
                }
                this.processDeltaLine(line);
            }
            const isEmpty = this.deltas.size === 0;
            if (!isEmpty) {
                await this.logMessage(`Loaded delta file: ${deltaFilePath} with ${this.deltas.size} entries.`);
            }
            else {
                await this.logMessage(`WARNING: blank or invalid delta file: ${deltaFilePath}.`, true);
            }
        }
    }
    async logMessage(message, includeConsole = false) {
        if (this.logFilePath) {
            if (typeof message === 'string') {
                await fs.appendFile(this.logFilePath, `${message}${Constants.EOL}`);
            }
            else {
                await fs.appendFile(this.logFilePath, `${JSON.stringify(message)}${Constants.EOL}`);
            }
        }
        else if (this.debugLog) {
            this.debugLog(typeof message === 'string' ? message : JSON.stringify(message));
        }
        if (!this.isConsoleQuiet && (includeConsole || this.deltaOptions.logAllMessagesToConsole)) {
            /* eslint-disable-next-line no-console */
            console.log(message);
        }
    }
    async validateDeltaOptions(deltaOptions) {
        const result = () => {
            if (!deltaOptions.source) {
                return 'No delta -s(ource) specified.';
            }
            return null;
        };
        return Promise.resolve(result());
    }
}
//# sourceMappingURL=delta-provider.js.map
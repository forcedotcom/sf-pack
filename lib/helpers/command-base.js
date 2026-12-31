import path from 'node:path';
import { Ux, SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages, SfError } from '@salesforce/core';
import Utils from './utils.js';
import { SfQuery } from './sf-query.js';
import { Office } from './office.js';
import { OptionsFactory } from './options-factory.js';
// Initialize Messages with the current plugin directory
Messages.importMessagesDirectoryFromMetaUrl(import.meta.url);
export class ConditionalError extends Error {
    isRethrown = false;
    constructor(message, isRethrown = false) {
        super(message);
        this.isRethrown = isRethrown;
    }
}
export class CommandBase extends SfCommand {
    // Load the specific messages for this file. Messages from @salesforce/command, @salesforce/core,
    // or any library that is using the messages framework can also be loaded this way.
    static messages = Messages.loadMessages('@salesforce/sf-pack', 'sf-pack');
    static targetOrgFlagName = 'target-org';
    static commonFlags = {
        [CommandBase.targetOrgFlagName]: Flags.requiredOrg({
            aliases: ['username', 'u'],
        })
    };
    static uxInst;
    org;
    gotError = false;
    // Set by loadOptionsFile when it wrote a default options file
    optionsFileCreated;
    get orgAlias() {
        this.debug('Start orgAlias');
        return this.org?.getUsername();
    }
    get orgId() {
        this.debug('Start orgId');
        return this.org?.getOrgId();
    }
    get connection() {
        this.debug('Start connection');
        return this.org?.getConnection();
    }
    // The target org for commands that declare the required target-org flag
    get requiredOrg() {
        if (!this.org) {
            this.raiseError(`This command requires the ${CommandBase.targetOrgFlagName} flag.`);
        }
        return this.org;
    }
    get UX() {
        if (CommandBase.uxInst == null) {
            CommandBase.uxInst = new Ux({ jsonEnabled: this.jsonEnabled() });
        }
        return CommandBase.uxInst;
    }
    static async readIdsFromFlagOrFile(flagValue) {
        const ids = [];
        const trimFunc = (oldIds) => {
            const newIds = [];
            for (const id of oldIds ?? []) {
                if (id) {
                    newIds.push(id.trim());
                }
            }
            return newIds;
        };
        if (await Utils.pathExists(flagValue)) {
            for await (const line of Utils.readFileLines(flagValue)) {
                const results = trimFunc(line.split(','));
                ids.push(...results);
            }
        }
        else {
            ids.push(...trimFunc(flagValue.split(',')));
        }
        return ids;
    }
    async run() {
        this.debug('Start run');
        try {
            this.debug('Start runInternal');
            const result = await this.runInternal();
            this.debug('End runInternal');
            return this.optionsFileCreated ? { optionsFileCreated: this.optionsFileCreated } : result;
        }
        catch (err) {
            this.errorHandler(err);
            return undefined;
        }
        finally {
            this.log('Done.');
            process.exitCode = this.gotError ? 1 : 0;
        }
    }
    errorHandler(err, throwErr = false) {
        this.debug('Start errorHandler');
        this.gotError = true;
        let message;
        let error;
        if (err instanceof ConditionalError) {
            this.debug(err.stack);
            message = err.message;
            // Obey the re-thrown 
            error = throwErr && err.isRethrown ? err : null;
        }
        else if (err instanceof Error) {
            this.debug(err.stack);
            message = err.message;
            error = throwErr ? err : null;
        }
        else {
            message = `Error: ${JSON.stringify(err)}`;
            error = throwErr ? new Error(message) : null;
        }
        // With --json the failure must be reported in the JSON (status 1), not only as a warning
        if (this.jsonEnabled()) {
            const cause = err instanceof Error ? err : undefined;
            const name = cause?.name && cause.name !== 'Error' ? cause.name : 'CommandError';
            throw new SfError(message, name, [], 1, cause);
        }
        this.warn(message);
        if (error) {
            throw error;
        }
    }
    // If the options file doesn't exist yet, the default file is written and null is returned: the command should stop (exit 0).
    // If it exists, the options are loaded from it.
    async loadOptionsFile(type, optionsPath) {
        const exists = await Utils.pathExists(optionsPath);
        const options = await OptionsFactory.get(type, optionsPath);
        if (!exists) {
            this.UX.log(`Created default options file: ${optionsPath}. Update it and re-run the command.`);
            this.optionsFileCreated = optionsPath;
            return null;
        }
        if (!options) {
            this.raiseError(`Unable to read options file: ${optionsPath}.`);
        }
        return options;
    }
    // Resolves the report path (or the default) and replaces every {ORG} with the org alias
    resolveReportPath(reportPath, defaultPath) {
        return path.resolve(reportPath || defaultPath).replace(/\{ORG\}/g, this.orgAlias ?? '');
    }
    // Waits for running Apex tests (or the tests of the job) to finish; errors if any are still executing.
    // onRemaining is called with each non-zero count.
    async waitForApexTests(jobId, maxSeconds, onRemaining) {
        let recordCount = 0;
        for await (recordCount of SfQuery.waitForApexTests(this.requiredOrg, jobId, maxSeconds)) {
            if (recordCount === 0) {
                break;
            }
            onRemaining?.(recordCount);
        }
        if (recordCount !== 0) {
            this.raiseError(`${recordCount} Apex Test(s) are still executing - please try again later.`);
        }
    }
    // Logs the message (if any) with the report path, then writes the workbook
    writeWorkbook(workbookMap, reportPath, message) {
        if (message) {
            this.UX.log(`${message}: ${reportPath}`);
        }
        Office.writeXlxsWorkbook(workbookMap, reportPath);
    }
    raiseError(message) {
        throw new ConditionalError(message, false);
    }
    async parse(options, argv) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const flags = await super.parse(options, argv);
        this.org = flags.flags[CommandBase.targetOrgFlagName];
        return flags;
    }
}
//# sourceMappingURL=command-base.js.map
import { Lifecycle } from '@salesforce/core';
import Utils from './utils.js';
// SoqlQueryResult
export class SfEntity {
    id;
    parentId;
    name;
}
export class SfFolder extends SfEntity {
    developerName;
    type;
}
export class SfCodeCoverage {
    codeCoverage;
    totalCoveredLines;
    totalUncoveredLines;
    codeCoveragePercent;
    constructor() {
        this.codeCoverage = [];
    }
    calculateCodeCoverage() {
        this.totalCoveredLines = 0;
        this.totalUncoveredLines = 0;
        this.codeCoveragePercent = 0;
        let totalLines = 0;
        for (const item of this.codeCoverage ?? []) {
            if (item.coveredLines && item.uncoveredLines) {
                if (item.coveredLines) {
                    this.totalCoveredLines += item.coveredLines.length;
                }
                if (item.uncoveredLines) {
                    this.totalUncoveredLines += item.uncoveredLines.length;
                }
                totalLines += item.coveredLines.length + item.uncoveredLines.length;
            }
        }
        if (totalLines > 0) {
            this.codeCoveragePercent = (this.totalCoveredLines / totalLines) * 100;
        }
    }
}
export class SfCodeCoverageItem extends SfEntity {
    coveredLines;
    uncoveredLines;
    constructor() {
        super();
        this.coveredLines = [];
        this.uncoveredLines = [];
    }
    getCodeCoveragePercent() {
        const totalLines = this.coveredLines.length + this.uncoveredLines.length;
        return totalLines === 0 ? 0 : (this.coveredLines.length / totalLines) * 100;
    }
}
export class SfValidationRule extends SfEntity {
    active;
    errorMessage;
    description;
    errorConditionFormula;
    errorDisplayField;
}
export class SfQuery {
    // Escapes a value for use inside a SOQL string literal and returns the quoted literal i.e. O'Brien => 'O\'Brien'
    static quote(value) {
        const escaped = String(value ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'");
        return `'${escaped}'`;
    }
    // Get the SfFolder structure. SF only return parent folder information in the metadata. Need to build grandparent
    // structure for Reports, Dashboards, etc...
    static async getFolders(org) {
        if (!org) {
            return null;
        }
        const query = 'SELECT Id,ParentId,Name,DeveloperName,Type FROM Folder ORDER BY ParentId';
        const records = await SfQuery.queryOrg(org, query);
        const folders = [];
        for (const record of records) {
            const folder = new SfFolder();
            folder.id = record.Id;
            folder.name = record.Name;
            folder.type = record.Type;
            folder.parentId = record.ParentId;
            folder.developerName = record.DeveloperName;
            folders.push(folder);
        }
        return folders;
    }
    static async queryOrg(org, query, isToolingAPIQuery = false, allRows = false) {
        const connection = isToolingAPIQuery ? org.getConnection().tooling : org.getConnection();
        const maxFetch = 50_000;
        const results = await connection.query(query, {
            autoFetch: true,
            maxFetch,
            scanAll: allRows,
        });
        const records = results?.records ?? [];
        // jsforce reports done=false when maxFetch cuts the result short. Keep what we got, but tell the user it is partial.
        if (results && (results.done === false || results.totalSize > records.length)) {
            await Lifecycle.getInstance().emitWarning(`Query returned only ${records.length} of ${results.totalSize} records (maxFetch: ${maxFetch}). Results are incomplete: ${query}`);
        }
        return records;
    }
    static async getCodeCoverage(org) {
        if (!org) {
            return null;
        }
        const codeCoverage = new SfCodeCoverage();
        codeCoverage.codeCoverage = [];
        const query = 'SELECT ApexClassOrTrigger.Name,ApexClassOrTriggerId,NumLinesCovered,NumLinesUncovered,Coverage FROM ApexCodeCoverageAggregate ORDER BY ApexClassOrTrigger.Name ASC';
        const records = await SfQuery.queryOrg(org, query, true);
        for (const record of records) {
            const coverageItem = new SfCodeCoverageItem();
            coverageItem.id = record.ApexClassOrTriggerId;
            coverageItem.name = record.ApexClassOrTrigger?.Name;
            coverageItem.uncoveredLines = record.Coverage?.uncoveredLines || [];
            coverageItem.coveredLines = record.Coverage?.coveredLines || [];
            codeCoverage.codeCoverage.push(coverageItem);
        }
        return codeCoverage;
    }
    // Get all the Validation Rules from the specified Org
    static async getValidationRules(org, includeLogic = false) {
        if (!org) {
            return null;
        }
        const query = 'SELECT Id,Active,Description,EntityDefinition.DeveloperName,ErrorDisplayField,ErrorMessage FROM ValidationRule';
        const records = await SfQuery.queryOrg(org, query, true);
        const vrs = [];
        for (const record of records) {
            const vr = new SfValidationRule();
            vr.id = record.Id;
            vr.name = record.EntityDefinition?.DeveloperName;
            vr.active = record.Active;
            vr.errorMessage = record.ErrorMessage;
            vr.description = record.Description;
            vr.errorDisplayField = record.ErrorDisplayField;
            vrs.push(vr);
        }
        if (includeLogic) {
            // Tooling API Metadata can only be queried one row at a time: run the per-rule queries with bounded concurrency
            const concurrency = 5;
            let next = 0;
            const worker = async () => {
                while (next < vrs.length) {
                    const vr = vrs[next++];
                    const logicQuery = `SELECT Id, Metadata FROM ValidationRule WHERE Id=${SfQuery.quote(vr.id)}`;
                    const logicRecords = await SfQuery.queryOrg(org, logicQuery, true);
                    vr.errorConditionFormula = logicRecords[0]?.Metadata?.errorConditionFormula;
                }
            };
            await Promise.all(Array.from({ length: Math.min(concurrency, vrs.length) }, () => worker()));
        }
        return vrs;
    }
    static async *waitForRecordCount(org, query, recordCount = 0, maxWaitSeconds = 60, sleepMilliseconds = 5000) {
        // maxWaitSeconds <= 0 (or an invalid sleep interval) means no limit
        const maxCounter = maxWaitSeconds > 0 && sleepMilliseconds > 0 ? (maxWaitSeconds * 1000) / sleepMilliseconds : 0;
        let counter = 0;
        let records = null;
        while (maxCounter <= 0 || counter < maxCounter) {
            if (records?.length === recordCount) {
                break;
            }
            await Utils.sleep(sleepMilliseconds);
            records = await SfQuery.queryOrg(org, query);
            counter++;
            yield records.length;
        }
    }
    static async *waitForApexTests(org, parentJobId, waitCountMaxSeconds = 0) {
        if (!org) {
            return null;
        }
        // waitCountMaxSeconds <= 0 (the default) means wait without a time limit.
        // On timeout this does not throw: it stops polling and returns the last record count (non-zero).
        const maxSeconds = waitCountMaxSeconds > 0 ? waitCountMaxSeconds : 0;
        const startTime = Date.now();
        // Check every 30 seconds (or every maxSeconds if that is shorter) so we don't waste a bunch of queries
        const interval = maxSeconds > 0 && maxSeconds < 30 ? maxSeconds * 1000 : 30_000;
        // we want zero records
        const targetCount = 0;
        let query = `SELECT ApexClassId FROM ApexTestQueueItem WHERE Status NOT IN ('Completed', 'Failed', 'Aborted')`;
        // If we have a ApexJob Id - lets make sure its started
        let recordCount = 0;
        if (parentJobId) {
            const jobQuery = `SELECT Id FROM AsyncApexJob WHERE Id = ${SfQuery.quote(parentJobId)} AND Status IN ('Queued')`;
            // Just wait for batch to start
            for await (recordCount of SfQuery.waitForRecordCount(org, jobQuery, targetCount, waitCountMaxSeconds, interval)) {
                if (recordCount === targetCount) {
                    break;
                }
            }
            query += ` AND ParentJobId = ${SfQuery.quote(parentJobId)}`;
        }
        // Only the time left after waiting for the parent job to start is available for the test queue
        let remainingSeconds = maxSeconds;
        if (maxSeconds > 0) {
            remainingSeconds = maxSeconds - (Date.now() - startTime) / 1000;
            if (remainingSeconds <= 0 || (parentJobId && recordCount !== targetCount)) {
                // timed out while the parent job was still queued
                return recordCount;
            }
        }
        for await (recordCount of SfQuery.waitForRecordCount(org, query, targetCount, remainingSeconds, interval)) {
            yield recordCount;
            if (recordCount === targetCount) {
                break;
            }
        }
        return recordCount;
    }
    // Gets the SfSetupEntityAccess information for the specified SetupEntityTypes
    static getInClause(values = [''], isValueNumeric = false) {
        if (!values) {
            return null;
        }
        let inClause = '';
        if (isValueNumeric) {
            inClause = values.join(',');
        }
        else {
            for (const value of values) {
                if (inClause.length > 0) {
                    inClause += ',';
                }
                inClause += SfQuery.quote(value);
            }
        }
        return `IN (${inClause})`;
    }
}
//# sourceMappingURL=sf-query.js.map
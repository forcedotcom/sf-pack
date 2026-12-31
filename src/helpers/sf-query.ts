import { Lifecycle, Org } from '@salesforce/core';
import { QueryResult, Record } from '@jsforce/jsforce-node';
import Utils from './utils.js';

// SoqlQueryResult

export class SfEntity {
  public id!: string;
  public parentId!: string;
  public name!: string;
}

export class SfFolder extends SfEntity {
  public developerName!: string;
  public type!: string;
}

export class SfCodeCoverage {
  public codeCoverage: SfCodeCoverageItem[];
  public totalCoveredLines!: number;
  public totalUncoveredLines!: number;
  public codeCoveragePercent!: number;

  public constructor() {
    this.codeCoverage = [];
  }

  public calculateCodeCoverage(): void {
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
  public coveredLines: number[];
  public uncoveredLines: number[];

  public constructor() {
    super();
    this.coveredLines = [];
    this.uncoveredLines = [];
  }

  public getCodeCoveragePercent(): number {
    const totalLines = this.coveredLines.length + this.uncoveredLines.length;
    return totalLines === 0 ? 0 : (this.coveredLines.length / totalLines) * 100;
  }
}

export class SfValidationRule extends SfEntity {
  public active!: boolean;
  public errorMessage!: string;
  public description!: string;
  public errorConditionFormula!: string;
  public errorDisplayField!: string;
}

export class SfQuery {
  // Escapes a value for use inside a SOQL string literal and returns the quoted literal i.e. O'Brien => 'O\'Brien'
  public static quote(value: string): string {
    const escaped = String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'");
    return `'${escaped}'`;
  }

  // Get the SfFolder structure. SF only return parent folder information in the metadata. Need to build grandparent
  // structure for Reports, Dashboards, etc...
  public static async getFolders(org: Org): Promise<SfFolder[] | null> {
    if (!org) {
      return null;
    }
    const query = 'SELECT Id,ParentId,Name,DeveloperName,Type FROM Folder ORDER BY ParentId';
    const records = await SfQuery.queryOrg(org, query);
    const folders: SfFolder[] = [];
    for (const record of records) {
      const folder = new SfFolder();
      folder.id = record.Id as string;
      folder.name = record.Name;
      folder.type = record.Type;
      folder.parentId = record.ParentId;
      folder.developerName = record.DeveloperName;
      folders.push(folder);
    }
    return folders;
  }

  public static async queryOrg(
    org: Org,
    query: string,
    isToolingAPIQuery: boolean | undefined = false,
    allRows: boolean | undefined = false
  ): Promise<Record[]> {
    const connection = isToolingAPIQuery ? org.getConnection().tooling : org.getConnection();

    const maxFetch = 50_000;
    const results: QueryResult<Record> = await connection.query(query, {
      autoFetch: true,
      maxFetch,
      scanAll: allRows,
    });
    const records: Record[] = results?.records ?? [];
    // jsforce reports done=false when maxFetch cuts the result short. Keep what we got, but tell the user it is partial.
    if (results && (results.done === false || results.totalSize > records.length)) {
      await Lifecycle.getInstance().emitWarning(
        `Query returned only ${records.length} of ${results.totalSize} records (maxFetch: ${maxFetch}). Results are incomplete: ${query}`
      );
    }

    return records;
  }

  public static async getCodeCoverage(org: Org): Promise<SfCodeCoverage | null> {
    if (!org) {
      return null;
    }
    const codeCoverage = new SfCodeCoverage();
    codeCoverage.codeCoverage = [];
    const query =
      'SELECT ApexClassOrTrigger.Name,ApexClassOrTriggerId,NumLinesCovered,NumLinesUncovered,Coverage FROM ApexCodeCoverageAggregate ORDER BY ApexClassOrTrigger.Name ASC';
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
  public static async getValidationRules(org: Org, includeLogic = false): Promise<SfValidationRule[] | null> {
    if (!org) {
      return null;
    }
    const query =
      'SELECT Id,Active,Description,EntityDefinition.DeveloperName,ErrorDisplayField,ErrorMessage FROM ValidationRule';
    const records = await SfQuery.queryOrg(org, query, true);
    const vrs: SfValidationRule[] = [];
    for (const record of records) {
      const vr = new SfValidationRule();
      vr.id = record.Id as string;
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
      const worker = async (): Promise<void> => {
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

  public static async *waitForRecordCount(
    org: Org,
    query: string,
    recordCount = 0,
    maxWaitSeconds = 60,
    sleepMilliseconds = 5000
  ): AsyncGenerator<number, void, void> {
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

  public static async *waitForApexTests(
    org: Org,
    parentJobId: string | null,
    waitCountMaxSeconds = 0
  ): AsyncGenerator<number, number | null, void> {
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
  public static getInClause(values: string[] = [''], isValueNumeric = false): string | null {
    if (!values) {
      return null;
    }
    let inClause = '';
    if (isValueNumeric) {
      inClause = values.join(',');
    } else {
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

import path from 'node:path';
import {
  DescribeMetadataResult,
  DescribeMetadataObject,
  ListMetadataQuery,
  FileProperties,
} from '@jsforce/jsforce-node/lib/api/metadata.js';
import { DescribeSObjectResult } from '@jsforce/jsforce-node';
import { AuthInfo, Connection, Lifecycle, Org, AuthFields } from '@salesforce/core';
import Utils, { RestResult } from './utils.js';
import { RestAction } from './utils.js';
import { SfCore } from './sf-core.js';
import { SfFolder, SfQuery, SfEntity } from './sf-query.js';
import { ApiKind, SfClient } from './sf-client.js';
import { SfUI } from './sf-ui.js';

export class SfJobInfo {
  public id!: string;
  public batchId!: string;
  public state!: string;
  public createdDate!: string;
  public statusCount: number;
  public maxStatusCount: number;
  public jobKind!: ApiKind;

  public constructor() {
    this.statusCount = 0;
    this.maxStatusCount = 0;
  }

  public isDone(): boolean {
    // Holding1, Queued, Preparing, Processing, Aborted, Completed,Failed
    return this.state === 'Aborted' || this.state === 'Completed' || this.state === 'Failed' || this.state === 'Closed';
  }
}

export class SfTasks {
  // The Metadata API accepts at most 3 queries per list call
  protected static readonly MAX_LIST_QUERIES = 3;

  protected static proFolderPaths: Map<string, string> | null = null;

  public static async describeMetadata(org: Org): Promise<DescribeMetadataObject[] | null> {
    if (!org) {
      return null;
    }
    const response: DescribeMetadataResult = await org.getConnection().metadata.describe();
    const objects = response?.metadataObjects;
    if (!objects) {
      return [];
    }
    // The Metadata API returns a single object (not an array) when there is only one result
    return Array.isArray(objects) ? objects : [objects];
  }

  public static async *getTypesForPackage(
    org: Org,
    describeMetadatas: Set<any>,
    namespaces: Set<string> | null = null
  ): AsyncGenerator<any, void, void> {
    if (!org || !describeMetadatas) {
      return;
    }
    let folderPathMap: Map<string, string> | undefined;
    for (const describeMetadata of describeMetadatas) {
      const members = [];
      try {
        SfUI.writeMessageCallback(describeMetadata.xmlName as string);
        if (!describeMetadata.inFolder) {
          for await (const result of this.listMetadata(org, describeMetadata.xmlName as string, null, namespaces)) {
            members.push(result.fullName);
          }
        } else {
          const folderMetaName =
            describeMetadata.xmlName === SfCore.EMAIL_TEMPLATE_XML_NAME
              ? SfCore.EMAIL_TEMPLATE_XML_NAME
              : `${describeMetadata.xmlName as string}Folder`;

          // Get SOQL folder data (ONCE!)
          if (!folderPathMap) {
            folderPathMap = await this.getFolderSOQLData(org);
          }

          // Get all the folder metas, then list their contents in batches (one call per 3 folders)
          const folderMetas: FileProperties[] = [];
          for await (const folderMeta of this.listMetadata(org, folderMetaName, null, namespaces)) {
            folderMetas.push(folderMeta);
          }
          const items = await this.listMetadataQueries(
            org,
            folderMetas.map((f): ListMetadataQuery => ({ type: describeMetadata.xmlName as string, folder: f.fullName })),
            namespaces
          );
          // Items are named '<folder>/<name>'
          const itemsByFolder = new Map<string, FileProperties[]>();
          for (const item of items) {
            const folderName = path.posix.dirname(item.fullName);
            const folderItems = itemsByFolder.get(folderName) ?? [];
            folderItems.push(item);
            itemsByFolder.set(folderName, folderItems);
          }

          for (const folderMeta of folderMetas) {
            // Set the parent Id (used for nested folders)
            // Salesforce does not return the full path in the metadada
            //
            const id = folderMeta.id;
            const folderPath = folderPathMap.has(id) ? folderPathMap.get(id) : folderMeta.fullName;

            // Add the meta for just the folder
            members.push(folderPath);

            for (const inFolderMetadata of itemsByFolder.get(folderMeta.fullName) ?? []) {
              // Add the meta for the item in the folder
              members.push([folderPath, path.basename(inFolderMetadata.fullName)].join('/'));
            }
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : JSON.stringify(err);
        SfUI.writeMessageCallback(`ERROR: ${message}`);
        await Lifecycle.getInstance().emitWarning(
          `Unable to retrieve metadata type '${describeMetadata.xmlName as string}': ${message}. The type may be incomplete or missing from the package.`
        );
      }

      yield { name: describeMetadata.xmlName, members };
    }
  }

  public static async *listMetadata(
    org: Org,
    metadataType: string,
    folder: string | null = null,
    namespaces: Set<string> | null = null
  ): AsyncGenerator<FileProperties, void, void> {
    if (!org || !metadataType) {
      return;
    }

    const query: ListMetadataQuery = folder ? { type: metadataType, folder } : { type: metadataType };
    for (const result of await this.listMetadataQueries(org, [query], namespaces)) {
      yield result;
    }
  }

  public static async listMetadatas(
    org: Org,
    metadataTypes: Iterable<string>,
    folder: string | null = null,
    namespaces: Set<string> | null = null
  ): Promise<Map<string, FileProperties[]> | null> {
    if (!org || !metadataTypes) {
      return null;
    }
    const response = new Map<string, FileProperties[]>();
    const types = [...metadataTypes];
    const queries = types.map((type): ListMetadataQuery => (folder ? { type, folder } : { type }));
    const results = await this.listMetadataQueries(org, queries, namespaces);
    for (const metadataType of types) {
      response.set(metadataType, []);
    }
    for (const result of results) {
      // A single type needs no attribution, otherwise group by the type reported by the API
      const owner = types.length === 1 ? types[0] : result.type;
      response.get(owner)?.push(result);
    }
    return response;
  }

  public static async describeObject(org: Org, objectName: string): Promise<DescribeSObjectResult | null> {
    if (!org || !objectName) {
      return null;
    }
    const results = await org.getConnection().describe(objectName);
    return results;
  }

  public static async enqueueApexTests(
    org: Org,
    sfEntities?: SfEntity[],
    shouldSkipCodeCoverage = false
  ): Promise<RestResult | null> {
    if (!org) {
      return null;
    }

    // Create request body: https://developer.salesforce.com/docs/atlas.en-us.api_tooling.meta/api_tooling/intro_rest_resources.htm
    const classIds: string[] = [];
    for (const record of sfEntities ?? []) {
      classIds.push(record.id);
    }
    const body = {
      classids: classIds.length > 0 ? classIds.toString() : null,
      maxFailedTests: -1,
      testLevel: classIds.length > 0 ? 'RunSpecifiedTests' : 'RunLocalTests',
      skipCodeCoverage: shouldSkipCodeCoverage,
    };
    const client = new SfClient(org);
    const uri = `${await client.getBaseUri(ApiKind.TOOLING)}runTestsAsynchronous/`;

    // NOTE: If this returns 500 the daily limit may have been reached
    const result = await client.doAction(RestAction.POST, uri, body);
    if (!result.id) {
      result.id = result.body;
    }
    return result;
  }

  public static async getBulkJobStatus(org: Org, jobInfo: SfJobInfo): Promise<SfJobInfo | null> {
    if (!org || !jobInfo) {
      return null;
    }

    // /services/data/vXX.X/jobs/ingest/jobID
    const client = new SfClient(org);
    const uri = `${await client.getBaseUri(jobInfo.jobKind)}${jobInfo.id}`;
    const result = await client.doAction(RestAction.GET, uri);

    // Carry the job's identity and poll bookkeeping forward
    const newJobInfo = new SfJobInfo();
    newJobInfo.id = jobInfo.id;
    newJobInfo.batchId = jobInfo.batchId;
    newJobInfo.jobKind = jobInfo.jobKind;
    newJobInfo.maxStatusCount = jobInfo.maxStatusCount;
    newJobInfo.statusCount = jobInfo.statusCount + 1;
    newJobInfo.createdDate = result.body?.createdDate ?? jobInfo.createdDate;
    if (result.isError) {
      newJobInfo.state = 'Failed';
    } else {
      switch (result.body.state) {
        // The Bulk API 2.0 reports 'JobComplete'. isDone() recognizes 'Completed'.
        case 'JobComplete':
          newJobInfo.state = 'Completed';
          break;
        default:
          newJobInfo.state = result.body.state;
          break;
      }
    }
    return newJobInfo;
  }

  public static async *waitForJob(
    org: Org,
    jobInfo: SfJobInfo,
    maxWaitSeconds = -1,
    sleepMilliseconds = 5000
  ): AsyncGenerator<SfJobInfo, SfJobInfo | null, void> {
    if (!org || !jobInfo) {
      return null;
    }
    const maxCounter = (maxWaitSeconds * 1000) / sleepMilliseconds;
    // Work on a copy so the caller's jobInfo is not mutated
    jobInfo = Object.assign(new SfJobInfo(), jobInfo);
    jobInfo.statusCount = 0;
    jobInfo.maxStatusCount = maxCounter;
    while ((maxCounter <= 0 || jobInfo.statusCount < maxCounter) && !jobInfo.isDone()) {
      await Utils.sleep(sleepMilliseconds);

      // getBulkJobStatus increments statusCount (accumulates across polls)
      // org and jobInfo were validated above, so a status is always returned
      jobInfo = (await SfTasks.getBulkJobStatus(org, jobInfo)) as SfJobInfo;

      yield jobInfo;
    }

    return jobInfo;
  }

  public static async getOrgInfo(org: Org): Promise<AuthFields | null> {
    if (!org) {
      return null;
    }
    const authInfo = await AuthInfo.create({ username: org.getUsername() });
    return authInfo.getFields(true);
  }

  public static async getConnection(username: string): Promise<Connection | null> {
    if (!username) {
      return null;
    }
    const authInfo = await AuthInfo.create({ username });
    const connection = await Connection.create({ authInfo });
    return connection;
  }

  /**
   * Lists metadata for any number of queries, batching them into the Metadata API limit
   * of 3 queries per list call. Results are returned in query order.
   */
  protected static async listMetadataQueries(
    org: Org,
    queries: ListMetadataQuery[],
    namespaces: Set<string> | null = null
  ): Promise<FileProperties[]> {
    const conn = org.getConnection();
    const response: FileProperties[] = [];
    for (let i = 0; i < queries.length; i += SfTasks.MAX_LIST_QUERIES) {
      const batch = queries.slice(i, i + SfTasks.MAX_LIST_QUERIES);
      const results: FileProperties[] = await conn.metadata.list(batch.length === 1 ? batch[0] : batch);
      for (const result of results ?? []) {
        // If we have a metadata namespace AND
        //  We are excluding namespaces OR
        //  The list of allowed namespaces does not include the metadata namespace
        // Continue.
        if (result.namespacePrefix && !namespaces?.has(result.namespacePrefix)) {
          continue;
        }
        response.push(result);
      }
    }
    return response;
  }

  private static async getFolderSOQLData(org: Org): Promise<Map<string, string>> {
    if (!this.proFolderPaths) {
      const allFolders = await SfQuery.getFolders(org);
      if (!allFolders) {
        throw new Error('unable to query folders: org is required');
      }

      this.proFolderPaths = new Map<string, string>();
      for (const folder of allFolders) {
        if (!folder) {
          continue;
        }
        const pathParts = this.getFolderFullPath(allFolders, folder, []);
        this.proFolderPaths.set(folder.id, pathParts.join('/'));
      }
    }
    return this.proFolderPaths;
  }

  // Recursively looks up a Folder's parent until it reaches the tree's root.
  // This is only needed for Folder structures which are more than one level deep.
  // SF only returns a entities's direct parent.
  private static getFolderFullPath(folders: SfFolder[], currentFolder: SfFolder, pathParts: string[]): string[] {
    if (currentFolder.developerName) {
      pathParts.unshift(currentFolder.developerName.trim());
    }

    for (const folder of folders) {
      if (folder.id === currentFolder.parentId) {
        pathParts = this.getFolderFullPath(folders, folder, pathParts);
      }
    }
    return pathParts;
  }
}

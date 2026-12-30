import path from 'node:path';
import { AuthInfo, Connection, Lifecycle } from '@salesforce/core';
import Utils from './utils.js';
import { SfCore } from './sf-core.js';
import { SfQuery } from './sf-query.js';
import SfConnection from './sf-connection.js';
import { SfUI } from './sf-ui.js';
// The path (below the API base url) of the bulk job resources
export const JobKinds = {
    BULK_QUERY: 'jobs/query/',
    BULK_INGEST: 'jobs/ingest/',
};
export class SfJobInfo {
    id;
    batchId;
    state;
    createdDate;
    statusCount;
    maxStatusCount;
    jobKind;
    constructor() {
        this.statusCount = 0;
        this.maxStatusCount = 0;
    }
    isDone() {
        // Holding1, Queued, Preparing, Processing, Aborted, Completed,Failed
        return this.state === 'Aborted' || this.state === 'Completed' || this.state === 'Failed' || this.state === 'Closed';
    }
}
export class SfTasks {
    // The Metadata API accepts at most 3 queries per list call
    static MAX_LIST_QUERIES = 3;
    static proFolderPaths = null;
    static async describeMetadata(org) {
        if (!org) {
            return null;
        }
        const response = await org.getConnection().metadata.describe();
        const objects = response?.metadataObjects;
        if (!objects) {
            return [];
        }
        // The Metadata API returns a single object (not an array) when there is only one result
        return Array.isArray(objects) ? objects : [objects];
    }
    static async *getTypesForPackage(org, describeMetadatas, namespaces = null) {
        if (!org || !describeMetadatas) {
            return;
        }
        let folderPathMap;
        for (const describeMetadata of describeMetadatas) {
            const members = [];
            try {
                SfUI.writeMessageCallback(describeMetadata.xmlName);
                if (!describeMetadata.inFolder) {
                    for await (const result of this.listMetadata(org, describeMetadata.xmlName, null, namespaces)) {
                        members.push(result.fullName);
                    }
                }
                else {
                    const folderMetaName = describeMetadata.xmlName === SfCore.EMAIL_TEMPLATE_XML_NAME
                        ? SfCore.EMAIL_TEMPLATE_XML_NAME
                        : `${describeMetadata.xmlName}Folder`;
                    // Get SOQL folder data (ONCE!)
                    if (!folderPathMap) {
                        folderPathMap = await this.getFolderSOQLData(org);
                    }
                    // Get all the folder metas, then list their contents in batches (one call per 3 folders)
                    const folderMetas = [];
                    for await (const folderMeta of this.listMetadata(org, folderMetaName, null, namespaces)) {
                        folderMetas.push(folderMeta);
                    }
                    const items = await this.listMetadataQueries(org, folderMetas.map((f) => ({ type: describeMetadata.xmlName, folder: f.fullName })), namespaces);
                    // Items are named '<folder>/<name>'
                    const itemsByFolder = new Map();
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
            }
            catch (err) {
                const message = err instanceof Error ? err.message : JSON.stringify(err);
                SfUI.writeMessageCallback(`ERROR: ${message}`);
                await Lifecycle.getInstance().emitWarning(`Unable to retrieve metadata type '${describeMetadata.xmlName}': ${message}. The type may be incomplete or missing from the package.`);
            }
            yield { name: describeMetadata.xmlName, members };
        }
    }
    static async *listMetadata(org, metadataType, folder = null, namespaces = null) {
        if (!org || !metadataType) {
            return;
        }
        const query = folder ? { type: metadataType, folder } : { type: metadataType };
        for (const result of await this.listMetadataQueries(org, [query], namespaces)) {
            yield result;
        }
    }
    static async listMetadatas(org, metadataTypes, folder = null, namespaces = null) {
        if (!org || !metadataTypes) {
            return null;
        }
        const response = new Map();
        const types = [...metadataTypes];
        const queries = types.map((type) => (folder ? { type, folder } : { type }));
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
    static async describeObject(org, objectName) {
        if (!org || !objectName) {
            return null;
        }
        const results = await org.getConnection().describe(objectName);
        return results;
    }
    /**
     * Queues the Apex tests (all local tests when there are no entities).
     * Resolves the id of the test run's job. Rejects when the request fails (i.e. the DailyAsyncApexTests limit).
     */
    static async enqueueApexTests(org, sfEntities, shouldSkipCodeCoverage = false) {
        if (!org) {
            return null;
        }
        // Create request body: https://developer.salesforce.com/docs/atlas.en-us.api_tooling.meta/api_tooling/intro_rest_resources.htm
        const classIds = [];
        for (const record of sfEntities ?? []) {
            classIds.push(record.id);
        }
        const body = {
            classids: classIds.length > 0 ? classIds.toString() : null,
            maxFailedTests: -1,
            testLevel: classIds.length > 0 ? 'RunSpecifiedTests' : 'RunLocalTests',
            skipCodeCoverage: shouldSkipCodeCoverage,
        };
        const conn = org.getConnection();
        // NOTE: If this fails with a 500 the daily limit may have been reached
        return conn.tooling.request({
            method: 'POST',
            url: `${SfConnection.baseUrl(conn)}/tooling/runTestsAsynchronous/`,
            body: JSON.stringify(body),
            headers: { 'content-type': 'application/json' },
        });
    }
    static async getBulkJobStatus(org, jobInfo) {
        if (!org || !jobInfo) {
            return null;
        }
        // /services/data/vXX.X/jobs/ingest/jobID
        const conn = org.getConnection();
        let body;
        let isError = false;
        try {
            body = await conn.requestGet(`${SfConnection.baseUrl(conn)}/${jobInfo.jobKind}${jobInfo.id}`);
        }
        catch {
            isError = true;
        }
        // Carry the job's identity and poll bookkeeping forward
        const newJobInfo = new SfJobInfo();
        newJobInfo.id = jobInfo.id;
        newJobInfo.batchId = jobInfo.batchId;
        newJobInfo.jobKind = jobInfo.jobKind;
        newJobInfo.maxStatusCount = jobInfo.maxStatusCount;
        newJobInfo.statusCount = jobInfo.statusCount + 1;
        newJobInfo.createdDate = body?.createdDate ?? jobInfo.createdDate;
        if (isError) {
            newJobInfo.state = 'Failed';
        }
        else {
            switch (body.state) {
                // The Bulk API 2.0 reports 'JobComplete'. isDone() recognizes 'Completed'.
                case 'JobComplete':
                    newJobInfo.state = 'Completed';
                    break;
                default:
                    newJobInfo.state = body.state;
                    break;
            }
        }
        return newJobInfo;
    }
    static async *waitForJob(org, jobInfo, maxWaitSeconds = -1, sleepMilliseconds = 5000) {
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
            jobInfo = (await SfTasks.getBulkJobStatus(org, jobInfo));
            yield jobInfo;
        }
        return jobInfo;
    }
    static async getOrgInfo(org) {
        if (!org) {
            return null;
        }
        const authInfo = await AuthInfo.create({ username: org.getUsername() });
        return authInfo.getFields(true);
    }
    static async getConnection(username) {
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
    static async listMetadataQueries(org, queries, namespaces = null) {
        const conn = org.getConnection();
        const response = [];
        for (let i = 0; i < queries.length; i += SfTasks.MAX_LIST_QUERIES) {
            const batch = queries.slice(i, i + SfTasks.MAX_LIST_QUERIES);
            const results = await conn.metadata.list(batch.length === 1 ? batch[0] : batch);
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
    static async getFolderSOQLData(org) {
        if (!this.proFolderPaths) {
            const allFolders = await SfQuery.getFolders(org);
            if (!allFolders) {
                throw new Error('unable to query folders: org is required');
            }
            this.proFolderPaths = new Map();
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
    static getFolderFullPath(folders, currentFolder, pathParts) {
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
//# sourceMappingURL=sf-tasks.js.map
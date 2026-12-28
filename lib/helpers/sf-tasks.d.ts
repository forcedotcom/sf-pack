import { DescribeMetadataObject, FileProperties } from '@jsforce/jsforce-node/lib/api/metadata.js';
import { DescribeSObjectResult } from '@jsforce/jsforce-node';
import { Connection, Org, AuthFields } from '@salesforce/core';
import { RestResult } from './utils.js';
import { SfEntity } from './sf-query.js';
import { ApiKind } from './sf-client.js';
export declare class SfJobInfo {
    id: string;
    batchId: string;
    state: string;
    createdDate: string;
    statusCount: number;
    maxStatusCount: number;
    jobKind: ApiKind;
    constructor();
    static fromRestResult(result: RestResult): SfJobInfo | null;
    static fromResults(results: any): SfJobInfo | null;
    isDone(): boolean;
}
export declare class SfTasks {
    static defaultMetaTypes: string[];
    protected static proFolderPaths: Map<string, string> | null;
    static describeMetadata(org: Org): Promise<DescribeMetadataObject[] | null>;
    static getTypesForPackage(org: Org, describeMetadatas: Set<any>, namespaces?: Set<string> | null): AsyncGenerator<any, void, void>;
    static listMetadata(org: Org, metadataType: string, folder?: string | null, namespaces?: Set<string> | null): AsyncGenerator<FileProperties, void, void>;
    static listMetadatas(org: Org, metadataTypes: Iterable<string>, folder?: string | null, namespaces?: Set<string> | null): Promise<Map<string, FileProperties[]> | null>;
    static describeObject(org: Org, objectName: string): Promise<DescribeSObjectResult | null>;
    static enqueueApexTests(org: Org, sfEntities?: SfEntity[], shouldSkipCodeCoverage?: boolean): Promise<RestResult | null>;
    static getBulkJobStatus(org: Org, jobInfo: SfJobInfo): Promise<SfJobInfo | null>;
    static waitForJob(org: Org, jobInfo: SfJobInfo, maxWaitSeconds?: number, sleepMilliseconds?: number): AsyncGenerator<SfJobInfo, SfJobInfo | null, void>;
    static getOrgInfo(org: Org): Promise<AuthFields | null>;
    static getMapFromSourceTrackingStatus(sourceTrackingStatues: any[]): any;
    static getConfigValue(configName: string): Promise<string>;
    static getMaxQueryLimit(): Promise<number>;
    static getDefaultOrgAlias(): Promise<string>;
    static getUnsupportedMetadataTypesFromReport(reportTypes: Record<string, any> | null | undefined): string[];
    static getUnsupportedMetadataTypes(): Promise<string[]>;
    static getConnection(username: string): Promise<Connection | null>;
    static executeAnonymousBlock(org: Org, apex: string): Promise<RestResult | null>;
    static getOrgLimits(org: Org): Promise<RestResult | null>;
    private static getFolderSOQLData;
    private static getFolderFullPath;
}

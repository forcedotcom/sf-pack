import { Connection, Org } from '@salesforce/core';
export type MetaDataInfo = {
    Id: string;
    MetaName: string;
    DataName: string;
    Filename: string;
};
export type MultipartResult = {
    code: number;
    id?: string;
    body: any;
    isError: boolean;
};
export default class SfConnection {
    static readonly metaDataInfo: Record<string, MetaDataInfo>;
    static fetch: typeof globalThis.fetch;
    static baseUrl(conn: Connection): string;
    static getBlob(conn: Connection, sobjectType: string, id: string, fieldName: string): Promise<Buffer>;
    static postMultipart(org: Org, objectName: string, objectRecord: unknown, fileName: string, filePath: string): Promise<MultipartResult>;
}

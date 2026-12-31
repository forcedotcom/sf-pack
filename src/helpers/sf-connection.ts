import { openAsBlob } from 'node:fs';
import { finished } from 'node:stream/promises';
import { Connection, Org } from '@salesforce/core';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';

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

// Helpers for the org's jsforce connection that jsforce does not cover directly
export default class SfConnection {
  public static readonly metaDataInfo: Record<string, MetaDataInfo> = {
    ContentVersion: {
      Id: 'Id',
      MetaName: 'entity_content',
      DataName: 'VersionData',
      Filename: 'PathOnClient',
    },
    Document: {
      Id: 'Id',
      MetaName: 'entity_document',
      DataName: 'Body',
      Filename: 'Name',
    },
    Attachment: {
      Id: 'Id',
      MetaName: 'entity_document',
      DataName: 'Body',
      Filename: 'Name',
    },
  };

  // Tests replace this to fake the multipart upload (jsforce does not do multipart)
  public static fetch: typeof globalThis.fetch = (input, init) => globalThis.fetch(input, init);

  // i.e. https://my.salesforce.com/services/data/v62.0
  public static baseUrl(conn: Connection): string {
    return `${conn.instanceUrl}/services/data/v${conn.getApiVersion()}`;
  }

  // Reads a blob field (i.e. ContentVersion.VersionData) as raw bytes. An HTTP error rejects.
  public static async getBlob(conn: Connection, sobjectType: string, id: string, fieldName: string): Promise<Buffer> {
    const url = [SfConnection.baseUrl(conn), 'sobjects', sobjectType, id, fieldName].join('/');
    const request = conn.request(url);
    const stream = request.stream();
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer | string) => chunks.push(Buffer.from(chunk)));
    // The request rejects on an HTTP error, the stream carries the raw (unparsed) bytes.
    // jsforce's stream is a duplex whose writable side never ends, so only wait for the readable side.
    await Promise.all([request, finished(stream, { writable: false })]);
    return Buffer.concat(chunks);
  }

  // POSTs a record plus its file as multipart/form-data (for files too big for a base64 JSON body)
  public static async postMultipart(
    org: Org,
    objectName: string,
    objectRecord: unknown,
    fileName: string,
    filePath: string
  ): Promise<MultipartResult> {
    const info = SfConnection.metaDataInfo[objectName];
    if (!info) {
      throw new Error(`MetaDataInfo not found for: ${objectName}.`);
    }
    // The auth file might have a stale access token
    await org.refreshAuth();
    const conn = org.getConnection();

    const form = new FormData();
    form.append(info.MetaName, new Blob([JSON.stringify(objectRecord)], { type: Constants.MIME_JSON }));
    form.append(info.DataName, await openAsBlob(filePath, { type: FsUtils.getMIMEType(fileName) }), fileName);

    const response = await SfConnection.fetch(`${SfConnection.baseUrl(conn)}/sobjects/${objectName}/`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${conn.accessToken as string}` },
      body: form,
    });
    const text = await response.text();
    let body: any = text;
    try {
      body = JSON.parse(text);
    } catch {
      // not JSON - keep the text
    }
    return {
      code: response.status,
      id: response.ok ? (body?.id as string | undefined) : undefined,
      body,
      isError: !response.ok,
    };
  }
}

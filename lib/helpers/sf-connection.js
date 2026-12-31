import { openAsBlob } from 'node:fs';
import { finished } from 'node:stream/promises';
import Constants from './constants.js';
import { FsUtils } from './fs-utils.js';
// Helpers for the org's jsforce connection that jsforce does not cover directly
export default class SfConnection {
    static metaDataInfo = {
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
    static fetch = (input, init) => globalThis.fetch(input, init);
    // i.e. https://my.salesforce.com/services/data/v62.0
    static baseUrl(conn) {
        return `${conn.instanceUrl}/services/data/v${conn.getApiVersion()}`;
    }
    // Reads a blob field (i.e. ContentVersion.VersionData) as raw bytes. An HTTP error rejects.
    static async getBlob(conn, sobjectType, id, fieldName) {
        const url = [SfConnection.baseUrl(conn), 'sobjects', sobjectType, id, fieldName].join('/');
        const request = conn.request(url);
        const stream = request.stream();
        const chunks = [];
        stream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        // The request rejects on an HTTP error, the stream carries the raw (unparsed) bytes.
        // jsforce's stream is a duplex whose writable side never ends, so only wait for the readable side.
        await Promise.all([request, finished(stream, { writable: false })]);
        return Buffer.concat(chunks);
    }
    // POSTs a record plus its file as multipart/form-data (for files too big for a base64 JSON body)
    static async postMultipart(org, objectName, objectRecord, fileName, filePath) {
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
            headers: { Authorization: `Bearer ${conn.accessToken}` },
            body: form,
        });
        const text = await response.text();
        let body = text;
        try {
            body = JSON.parse(text);
        }
        catch {
            // not JSON - keep the text
        }
        return {
            code: response.status,
            id: response.ok ? body?.id : undefined,
            body,
            isError: !response.ok,
        };
    }
}
//# sourceMappingURL=sf-connection.js.map
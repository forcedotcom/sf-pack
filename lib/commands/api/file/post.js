import { CommandBase } from '../../../helpers/command-base.js';
import { FileBase } from '../../../helpers/file-base.js';
import Utils from '../../../helpers/utils.js';
import SfConnection from '../../../helpers/sf-connection.js';
import Constants from '../../../helpers/constants.js';
export default class Post extends FileBase {
    static description = CommandBase.messages.getMessage('api.file.post.commandDescription');
    static examples = [
        `$ sf api file post -u myOrgAlias -r ContentVersions.csv
    Uploads the ContentVersion records defined in ContentVersions.csv using the {id} named files in ./ContentVersion.`,
        `$ sf api file post -u myOrgAlias -r ContentVersions.csv -c ContentDocumentId,VersionData,PathOnClient
    Uploads the ContentVersion records defined in ContentVersions.csv using only the columns: ContentDocumentId,VersionData,PathOnClient.`,
        `$ sf api file post -u myOrgAlias -r ContentVersions.csv -a
    Uploads the ContentVersion records defined in ContentVersions.csv. The whole process will stop on the first failure.`,
        `$ sf api file post -u myOrgAlias -m Attachment -r Attachments.csv
    Uploads the Attachment records defined in Attachment.csv.`
    ];
    static flags = {
        ...FileBase.flags,
    };
    async doFileAction(recordRaw) {
        let result;
        const raw = recordRaw;
        const fileName = raw[this.metadataInfo.Filename];
        const filePath = raw[this.metadataInfo.DataName];
        const record = this.sanitizeRecord(recordRaw, this.columns);
        if (!filePath) {
            this.errors.push(`No file path found for record: ${JSON.stringify(record)}.`);
            return null;
        }
        if (!(await Utils.pathExists(filePath))) {
            this.raiseError(`Path does not exists: ${filePath}.`);
        }
        const stats = await Utils.getPathStat(filePath);
        this.debug(`POSTing: ${this.metadataType} `);
        this.debug(`POSTing: ${JSON.stringify(record)}`);
        // Do we need to use a multi-part POST?
        try {
            if (stats.size > Constants.CONTENT_VERSION_MAX_SIZE) {
                // The file is sent as the binary part, so the record part must not carry the data (or the file path)
                delete record[this.metadataInfo.DataName];
                result = await SfConnection.postMultipart(this.requiredOrg, this.metadataType, record, fileName, filePath);
            }
            else {
                const base64Body = await Utils.readFile(filePath, Utils.ReadFileBase64EncodingOption);
                record[this.metadataInfo.DataName] = base64Body;
                result = await this.postFile(this.metadataType, record);
            }
        }
        catch (err) {
            result = {
                code: 0,
                isError: true,
                body: `Exception: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
        if (result.isError) {
            const errorMessage = `Error uploading: (${this.counter}) ${filePath} (${result.code}) => ${typeof result.body === 'string' ? result.body : JSON.stringify(result.body)}`;
            this.errors.push(errorMessage);
            this.debug(errorMessage);
        }
        this.UX.log(`(${this.counter}) ${result.isError ? 'FAILED: ' + filePath : 'wrote: ' + result.id}`);
        return result;
    }
    async postFile(objectName, objectRecord) {
        const result = { isError: false };
        const saveResults = await this.requiredOrg
            .getConnection()
            .sobject(objectName)
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            .insert(objectRecord);
        if (saveResults) {
            const saveResult = Array.isArray(saveResults) ? saveResults[0] : saveResults;
            if (saveResult.success) {
                result.id = saveResult.id;
            }
            else {
                const saveError = saveResult;
                result.isError = true;
                result.code = 400;
                result.body = JSON.stringify(saveError);
            }
        }
        return result;
    }
    sanitizeRecord(rawRecord, columns) {
        const raw = rawRecord;
        if (columns) {
            const newRaw = {};
            for (const column of columns) {
                if (column in raw) {
                    newRaw[column] = raw[column];
                }
                else {
                    this.raiseError(`The specified column/field ('${column}') does not exist in CSV record: ${JSON.stringify(raw)}`);
                }
            }
            return newRaw;
        }
        const copy = { ...raw };
        for (const key of ['Id', 'FileType']) {
            delete copy[key];
        }
        return copy;
    }
}
//# sourceMappingURL=post.js.map
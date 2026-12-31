import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import Utils from '../../helpers/utils.js';
import SfConnection from '../../helpers/sf-connection.js';
export default class Get extends CommandBase {
    static description = CommandBase.messages.getMessage('api.get.commandDescription');
    static examples = [
        `$ sf api get -u myOrgAlias -m Account -i 068r0000003slVtAAI
    Performs the GET REST API action against the Account metadata type with an id of 068r0000003slVtAAI and writes the body to 068r0000003slVtAAI.json.`,
        `$ sf api get -u myOrgAlias -t true -m Account -i 068r0000003slVtAAI -f ./output/files/{Id}.json
    Performs the GET REST API action against the Account metadata type with an id of 068r0000003slVtAAI and writes the body to ./output/files/068r0000003slVtAAI.json.`,
        `$ sf api get -u myOrgAlias -m ContentVersion.VersionData -i 068r0000003slVtAAI -f ./output/files/{Id}.pdf
    Performs the GET REST API action against the ContentVersion metadata type with an id of 068r0000003slVtAAI and writes the VersionData field value body to 068r0000003slVtAAI.pdf.`,
        `$ sf api get -u myOrgAlias -m ContentVersion.VersionData -i test/ContentVersionIds.txt -f ./output/files/{Id}.pdf
    Performs the GET REST API action against the ContentVersion metadata type for each of the ids contained in the test/ContentVersionIds.txt and writes the VersionData field value body to 068r0000003slVtAAI.pdf.`,
        `NOTE: Not all metadata types support field data access.`,
    ];
    static flags = {
        metadata: Flags.string({
            char: 'm',
            description: CommandBase.messages.getMessage('api.get.metadataFlagDescription'),
            required: true,
        }),
        ids: Flags.string({
            char: 'i',
            description: CommandBase.messages.getMessage('api.get.idsFlagDescription'),
            required: true,
        }),
        file: Flags.string({
            char: 'f',
            description: CommandBase.messages.getMessage('api.get.outputFoldersFlagDescription'),
        }),
        tooling: Flags.boolean({
            char: 't',
            description: CommandBase.messages.getMessage('api.get.toolingAPIFlagDescription'),
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
        const { flags } = await this.parse(Get);
        const conn = this.requiredOrg.getConnection();
        const [sobjectType, fieldName] = flags.metadata.split('.');
        if (fieldName && flags.tooling) {
            this.raiseError(`Blob field access (${flags.metadata}) is not supported with the tooling API.`);
        }
        const baseUrl = `${SfConnection.baseUrl(conn)}${flags.tooling ? '/tooling' : ''}`;
        const ids = await CommandBase.readIdsFromFlagOrFile(flags.ids);
        const result = { ids: [], files: [] };
        for (const id of ids) {
            const outFilePath = flags.file || '{Id}.json';
            const filePath = outFilePath.replace('{Id}', id);
            await Utils.mkDirPath(filePath, true);
            if (fieldName) {
                await Utils.writeFile(filePath, await SfConnection.getBlob(conn, sobjectType, id, fieldName));
            }
            else {
                const record = await conn.request(`${baseUrl}/sobjects/${sobjectType}/${id}`);
                await Utils.writeFile(filePath, JSON.stringify(record));
            }
            result.ids.push(id);
            result.files.push(filePath);
        }
        return result;
    }
}
//# sourceMappingURL=get.js.map
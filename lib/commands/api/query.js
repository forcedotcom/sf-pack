import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import SfConnection from '../../helpers/sf-connection.js';
export default class Query extends CommandBase {
    static description = CommandBase.messages.getMessage('api.query.commandDescription');
    static examples = [
        `$ sf api query -u myOrgAlias -q "SELECT Id, Name FROM Account"
    Performs the specified SOQL query against the query API endpoint and writes the JSON result to the console.`,
    ];
    static flags = {
        query: Flags.string({
            char: 'q',
            description: CommandBase.messages.getMessage('api.query.soqlFlagDescription'),
            required: true,
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
        const { flags } = await this.parse(Query);
        const soql = flags.query;
        const conn = this.requiredOrg.getConnection();
        let body;
        try {
            body = await conn.request(`${SfConnection.baseUrl(conn)}/query?q=${encodeURIComponent(soql)}`);
        }
        catch (err) {
            return this.raiseError(err.message);
        }
        this.UX.log(JSON.stringify({ code: 200, body }));
        this.UX.log(JSON.stringify(body.records));
        return body;
    }
}
//# sourceMappingURL=query.js.map
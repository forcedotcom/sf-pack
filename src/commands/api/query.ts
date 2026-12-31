import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import SfConnection from '../../helpers/sf-connection.js';

export type ApiQueryResult = Record<string, unknown>;

export default class Query extends CommandBase<ApiQueryResult> {
  public static description = CommandBase.messages.getMessage('api.query.commandDescription');

  public static examples = [
    `$ sf api query -u myOrgAlias -q "SELECT Id, Name FROM Account"
    Performs the specified SOQL query against the query API endpoint and writes the JSON result to the console.`,
  ];

  public static readonly flags = {
    query: Flags.string({
      char: 'q',
      description: CommandBase.messages.getMessage('api.query.soqlFlagDescription'),
      required: true,
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<ApiQueryResult | undefined> {
    const { flags } = await this.parse(Query);
    const soql = flags.query as string;
    const conn = this.requiredOrg.getConnection();

    let body: ApiQueryResult;
    try {
      body = await conn.request<ApiQueryResult>(`${SfConnection.baseUrl(conn)}/query?q=${encodeURIComponent(soql)}`);
    } catch (err) {
      return this.raiseError((err as Error).message);
    }
    this.UX.log(JSON.stringify({ code: 200, body }));
    this.UX.log(JSON.stringify(body.records));
    return body;
  }
}

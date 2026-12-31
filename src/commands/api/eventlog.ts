import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import Utils from '../../helpers/utils.js';
import SfConnection from '../../helpers/sf-connection.js';
import { EventLogOptions } from '../../helpers/eventlog-options.js';

export type EventLogResult = { files: string[]; errors: string[] };

export default class EventLog extends CommandBase<EventLogResult> {
  public static description = CommandBase.messages.getMessage('api.eventlog.commandDescription');

  public static examples = [
    `$ sf api eventlog  -u myOrgAlias --options options/eventlog-options.json
    Retrieves the EventLog files from the myOrgAlias Org for the option specified in the options/eventlog-options.json file.
    $ sf api eventlog --options options/eventlog-options.json
    Retrieves the EventLog files from the default Org for the option specified in the options/eventlog-options.json file.`,
  ];

  public static readonly flags = {
    options: Flags.string({
      description: CommandBase.messages.getMessage('api.eventlog.optionsFlagDescription')
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };
  
  protected async runInternal(): Promise<EventLogResult | undefined> {
    const { flags } = await this.parse(EventLog);
    
    let options: EventLogOptions | null;
    // A missing options file is created with the defaults and the command stops
    if (flags.options) {
      options = await this.loadOptionsFile(EventLogOptions, flags.options as string);
      if (!options) {
        return;
      }
    } else {
      options = new EventLogOptions();
      await options.loadDefaults();
    }
    const soql = options.soqlQuery;
    if (!soql) {
      this.raiseError('No SOQL query specified.');
    }
    const conn = this.requiredOrg.getConnection();
    const files: string[] = [];
    const errors: string[] = [];

    let body: { totalSize?: number; records: any[] };
    try {
      body = await conn.request(`${SfConnection.baseUrl(conn)}/query?q=${encodeURIComponent(soql)}`);
    } catch (err) {
      this.UX.log('SOQL: ' + soql);
      return this.raiseError((err as Error).message);
    }
    if(body.totalSize === 0) {
      this.UX.log('No EventLogFile records were returned by the query.');
      this.UX.log('SOQL: ' + soql);
      return;
    }

    for (const eventLog of body.records) {
      
      if(!eventLog.LogFile) {
        this.UX.log('SOQL: ' + soql);
        this.raiseError('The EventLogFile SOQL query must specify the LogFile attribute.');
        return;
      }
      if(!eventLog.Id) {
        this.UX.log('SOQL: ' + soql);
        this.raiseError('The EventLogFile SOQL query must specify the Id attribute.');
        return;
      }
      if(eventLog.LogFileLength === 0) {
        this.UX.log(`The EventLog Id: ${eventLog.Id} has no data.`);
        continue;
      }
      
      // A failure on one log file must not prevent the remaining files from being retrieved
      try {
        const content = await SfConnection.getBlob(conn, 'EventLogFile', eventLog.Id as string, 'LogFile');
        if (!options.outputFolder) {
          throw new Error('No output folder specified.');
        }
        const outFilePath: string = path.join(options.outputFolder,`${eventLog.Id}.csv`);

        this.UX.log(`Writing EventLogFile: ${outFilePath}`);
        await Utils.writeFile(outFilePath, content);
        files.push(outFilePath);
      } catch (err) {
        this.gotError = true;
        const message = `Failed to retrieve EventLogFile Id: ${eventLog.Id}: ${(err as Error).message}`;
        errors.push(message);
        this.warn(message);
      }
    }
    return { files, errors };
  }
}

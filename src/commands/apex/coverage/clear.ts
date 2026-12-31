import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';

export type CoverageClearResult = {
  deleted: Array<{ type: string; id: string }>;
};

export default class Clear extends CommandBase<CoverageClearResult> {
  public static defaultJobStatusWaitMax = -1;
  public static description = CommandBase.messages.getMessage('apex.coverage.clear.commandDescription');
  // Don't include ApexCodeCoverage as these records appear to be auto-generate if they are deleted;
  public static defaultMetadataTypes = ['ApexCodeCoverageAggregate'];
  public static examples = [
    `$ sf apex coverage clear -u myOrgAlias
    Deletes the existing instances of ${Clear.defaultMetadataTypes.join(',')} from the specific Org.`,
  ];

  public static readonly flags = {
    metadatas: Flags.string({
      char: 'm',
      description: CommandBase.messages.getMessage('apex.coverage.clear.metadataFlagDescription', [
        Clear.defaultMetadataTypes.join(','),
      ]),
    }),
    classOrTriggerNames: Flags.string({
      char: 'n',
      description: CommandBase.messages.getMessage('apex.coverage.clear.classOrTriggerNamesFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<CoverageClearResult> {
    const { flags } = await this.parse(Clear);
    this.UX.log('Checking for pending tests...');

    // Wait (without a time limit, as before) for running tests to finish before clearing
    await this.waitForApexTests(null, 0);

    // Clear Code Coverage Metadata
    const metaDataTypes: string[] = flags.metadatas ? flags.metadatas.split(',') : Clear.defaultMetadataTypes;

    let whereClause = '';
    if (flags.classOrTriggerNames) {
      const names = [...flags.classOrTriggerNames.split(',')].map((record: string) => SfQuery.quote(record)).join(',');
      whereClause = ` WHERE ApexClassorTrigger.Name in (${names})`;
    }

    this.UX.log('Clearing Code Coverage Data.');
    const deleted: Array<{ type: string; id: string }> = [];
    for (const metaDataType of metaDataTypes) {
      const query = `SELECT Id FROM ${metaDataType} ${whereClause}`;
      const records = await SfQuery.queryOrg(this.requiredOrg, query, true);
      if (records && records.length > 0) {
        this.UX.log(`Clearing ${records.length} ${metaDataType} records...`);
        let counter = 0;
        const tooling = this.requiredOrg.getConnection().tooling;
        for (const record of records) {
          const id = record.Id as string;
          // A failed delete rejects (HTTP error)
          await tooling.destroy(metaDataType, id);
          this.UX.log(`(${++counter}/${records.length}) Deleted id: ${id}`);
          deleted.push({ type: metaDataType, id });
        }
        this.UX.log('Cleared.');
      }
    }
    return { deleted };
  }
}

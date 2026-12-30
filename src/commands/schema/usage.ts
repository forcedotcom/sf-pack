import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfQuery } from '../../helpers/sf-query.js';
import Constants from '../../helpers/constants.js';

export type UsageResult = { reportPath: string; sheets: string[] };

export default class Usage extends CommandBase<UsageResult> {
  public static description = CommandBase.messages.getMessage('schema.usage.commandDescription');

  public static defaultReportPath = 'CustomFieldUsage-{ORG}.xlsx';

  public static examples = [
    `$ sf schema usage -u myOrgAlias
    Generates a ${Usage.defaultReportPath.replace(
      /\{ORG\}/,
      'myOrgAlias'
    )} report detailing the CustomField usage for the specified objects.`,
  ];

  public static readonly flags = {
    objects: Flags.string({
      char: 'm',
      description: CommandBase.messages.getMessage('schema.usage.objectsFlagDescription'),
      required: true,
    }),
    report: Flags.file({
      char: 'r',
      description: CommandBase.messages.getMessage('schema.usage.reportFlagDescription', [Usage.defaultReportPath]),
    }),
    namespaces: Flags.string({
      char: 'n',
      description: CommandBase.messages.getMessage('namespacesFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<UsageResult | undefined> {
    const { flags } = await this.parse(Usage);

    const customObjects: string[] = [];
    const missingObjects: string[] = [];
    const usageObjectNames = new Map<string, string>();
    for (const metaName of flags.objects.split(',')) {
      const trimmed: string = metaName.trim();
      if (trimmed.endsWith(Constants.CUSTOM_SUFFIX)) {
        customObjects.push(trimmed.split(Constants.CUSTOM_SUFFIX)[0]);
      } else {
        usageObjectNames.set(trimmed, trimmed);
      }
    }

    // CustomFields for standard SF objects must be queried by Object Name
    // CustomFields for Custom SF objects must be queried by Object Id
    if (customObjects.length > 0) {
      const query = `SELECT Id, DeveloperName FROM CustomObject WHERE DeveloperName ${SfQuery.getInClause(customObjects) as string}`;
      const results = await SfQuery.queryOrg(this.requiredOrg, query, true);
      const foundNames = new Set<string>();
      for (const result of results) {
        usageObjectNames.set(result.Id as string, `${result.DeveloperName as string}${Constants.CUSTOM_SUFFIX}`);
        foundNames.add((result.DeveloperName as string).toLowerCase());
      }
      for (const name of customObjects) {
        if (!foundNames.has(name.toLowerCase())) {
          missingObjects.push(`${name}${Constants.CUSTOM_SUFFIX}`);
        }
      }
    }

    if (usageObjectNames.size === 0) {
      this.raiseError(
        missingObjects.length > 0
          ? `Custom object(s) not found: ${missingObjects.join(', ')}`
          : 'No metadata types specified.'
      );
    }
    if (missingObjects.length > 0) {
      this.warn(`Custom object(s) not found: ${missingObjects.join(', ')}`);
    }

    const workbookMap = new Map<string, string[][]>();

    for (const nameOrId of usageObjectNames.keys()) {
      let query = `SELECT Id, DeveloperName FROM CustomField WHERE TableEnumOrId = ${SfQuery.quote(nameOrId)}`;
      const fieldMap = new Map<string, string>();
      for (const result of await SfQuery.queryOrg(this.requiredOrg, query, true)) {
        fieldMap.set(result.Id as string, result.DeveloperName as string);
      }
      query = `
          SELECT RefMetadataComponentName, MetadataComponentType, MetadataComponentName
          FROM MetadataComponentDependency
          WHERE 
            RefMetadataComponentId ${SfQuery.getInClause(Array.from(fieldMap.keys())) as string} AND 
            RefMetadataComponentType = 'CustomField'
          ORDER By RefMetadataComponentName`;

      const usageData = [['Field Name', 'Reference Type', 'Reference Name']];
      for (const result of await SfQuery.queryOrg(this.requiredOrg, query, true)) {
        usageData.push([
          result.RefMetadataComponentName as string,
          result.MetadataComponentType as string,
          result.MetadataComponentName as string,
        ]);
      }
      workbookMap.set(usageObjectNames.get(nameOrId) ?? nameOrId, usageData);
    }

    const reportPath = this.resolveReportPath(flags.report as string, Usage.defaultReportPath);

    try {
      this.writeWorkbook(workbookMap, reportPath, 'Writing CustomField usage report');
    } catch (err) {
      this.UX.log('Error writing usage report: ' + JSON.stringify(err instanceof Error ? err.message : String(err)));
      throw err;
    }
    return { reportPath, sheets: Array.from(workbookMap.keys()) };
  }
}

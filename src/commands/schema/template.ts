import path from 'node:path';
import { DescribeSObjectResult, Field } from '@jsforce/jsforce-node';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfTasks } from '../../helpers/sf-tasks.js';
import { OptionsFactory } from '../../helpers/options-factory.js';
import { TemplateOptions } from '../../helpers/template-options.js';
import { SfCore } from '../../helpers/sf-core.js';
import Utils from '../../helpers/utils.js';

export type TemplateResult = { reportPaths: string[] };

export default class Template extends CommandBase<TemplateResult> {
  public static description = CommandBase.messages.getMessage('schema.template.commandDescription');

  public static defaultReportPath = 'DataTemplate-{ORG}.csv';

  public static examples = [
    `$ sf schema template -u myOrgAlias
    Generates one or more ${Template.defaultReportPath.replace(
      /\{ORG\}/,
      'myOrgAlias'
    )} CSV import files for an Org's configured metadata.`,
  ];

  public static readonly flags = {
    report: Flags.file({
      char: 'r',
      description: CommandBase.messages.getMessage('schema.template.reportFlagDescription', [
        Template.defaultReportPath,
      ])
    }),
    metadata: Flags.string({
      char: 'm',
      description: CommandBase.messages.getMessage('schema.template.metadataFlagDescription'),
    }),
    options: Flags.file({
      description: CommandBase.messages.getMessage('schema.template.optionsFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected options!: TemplateOptions;

  protected async runInternal(): Promise<TemplateResult | undefined> {
    const { flags } = await this.parse(Template);
    // A missing options file is created with the defaults and the command stops
    let options: TemplateOptions | null;
    if (flags.options) {
      options = await this.loadOptionsFile(TemplateOptions, flags.options as string);
      if (!options) {
        return;
      }
    } else {
      options = await OptionsFactory.get(TemplateOptions);
      if (!options) {
        this.raiseError('Unable to read options file.');
      }
    }
    this.options = options;

    let sortedTypeNames: Set<string> | null = null;
    if (flags.metadata) {
      sortedTypeNames = new Set<string>((flags.metadata as string).split(','));
    }

    if(!sortedTypeNames?.size) {
      this.UX.log('Nothing to do - no Metadata Types specified (-m).');
      return;
    }

    let counter = 0;
    const schemas = new Set<string>();
    const workbook = new Map<string, string[][]>();
    
    for (const metaDataType of sortedTypeNames) {
      this.UX.log(`Gathering (${++counter}/${sortedTypeNames.size}) ${metaDataType} schema...`);
      try {
        const schema: DescribeSObjectResult | null = await SfTasks.describeObject(this.requiredOrg, metaDataType);
        if (!schema) {
          throw new Error(`Unable to describe ${metaDataType}`);
        }
        // Avoid duplicates (Account)
        if (schemas.has(schema.name)) {
          continue;
        }

        // Get alphabetical map
        const fieldMap = new Map<string,Field>();
        for (const field of schema.fields) {
          fieldMap.set(field.name, field);
        }
        const fieldNames: string[] = Utils.sortArray(Array.from(fieldMap.keys()));
        const headerRow: string[] = [];
        const valueRow: string[] = [];
        for(const fieldName of fieldNames) {
          const field = fieldMap.get(fieldName);
          if (!field) {
            continue;
          }
          if(this.options.isExcluded(field)) {
            this.UX.log(`Skipping field '${fieldName}' due to exclude rule (options)`);
            continue;
          }
          headerRow.push(field.label);

          let value: string;
            try{
              value = SfCore.generateValue(field) as string;
            } catch (err) {
              value = err instanceof Error ? err.message : String(err);
            }
            valueRow.push(value);
        }
        const sheetData: string[][] = [];
        sheetData.push([...headerRow]);
        sheetData.push([...valueRow]);

        workbook.set(metaDataType, sheetData);
        schemas.add(schema.name);

      } catch (err) {
        this.UX.log(`FAILED: ${err instanceof Error ? err.message : String(err)}.`);
      }
    }

    const reportPathFlag = flags.report as string;
    const reportFilePath = this.resolveReportPath(reportPathFlag, Template.defaultReportPath);
    const ext = path.extname(reportFilePath);
    const fileName = reportFilePath.replace(ext,'');

    const reportPaths: string[] = [];
    for( const metadataName of workbook.keys()) {
      const filePath = `${fileName}.${metadataName}${ext}`;
      reportPaths.push(filePath);
      this.UX.log(`Writing ${filePath}`);
      await Utils.writeCSVFile(filePath, workbook.get(metadataName) ?? []);
    }

    // Write options JSON incase there have been structure changes since it was last saved.
    if (flags.options) {
      await this.options.save(flags.options as string);
    }
    return { reportPaths };
  }
}

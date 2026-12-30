import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfTasks } from '../../helpers/sf-tasks.js';
import { OptionsFactory } from '../../helpers/options-factory.js';
import { TemplateOptions } from '../../helpers/template-options.js';
import { SfCore } from '../../helpers/sf-core.js';
import Utils from '../../helpers/utils.js';
export default class Template extends CommandBase {
    static description = CommandBase.messages.getMessage('schema.template.commandDescription');
    static defaultReportPath = 'DataTemplate-{ORG}.csv';
    static examples = [
        `$ sf schema template -u myOrgAlias
    Generates one or more ${Template.defaultReportPath.replace(/\{ORG\}/, 'myOrgAlias')} CSV import files for an Org's configured metadata.`,
    ];
    static flags = {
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
    options;
    async runInternal() {
        const { flags } = await this.parse(Template);
        // A missing options file is created with the defaults and the command stops
        let options;
        if (flags.options) {
            options = await this.loadOptionsFile(TemplateOptions, flags.options);
            if (!options) {
                return;
            }
        }
        else {
            options = await OptionsFactory.get(TemplateOptions);
            if (!options) {
                this.raiseError('Unable to read options file.');
            }
        }
        this.options = options;
        let sortedTypeNames = null;
        if (flags.metadata) {
            sortedTypeNames = new Set(flags.metadata.split(','));
        }
        if (!sortedTypeNames?.size) {
            this.UX.log('Nothing to do - no Metadata Types specified (-m).');
            return;
        }
        let counter = 0;
        const schemas = new Set();
        const workbook = new Map();
        for (const metaDataType of sortedTypeNames) {
            this.UX.log(`Gathering (${++counter}/${sortedTypeNames.size}) ${metaDataType} schema...`);
            try {
                const schema = await SfTasks.describeObject(this.requiredOrg, metaDataType);
                if (!schema) {
                    throw new Error(`Unable to describe ${metaDataType}`);
                }
                // Avoid duplicates (Account)
                if (schemas.has(schema.name)) {
                    continue;
                }
                // Get alphabetical map
                const fieldMap = new Map();
                for (const field of schema.fields) {
                    fieldMap.set(field.name, field);
                }
                const fieldNames = Utils.sortArray(Array.from(fieldMap.keys()));
                const headerRow = [];
                const valueRow = [];
                for (const fieldName of fieldNames) {
                    const field = fieldMap.get(fieldName);
                    if (!field) {
                        continue;
                    }
                    if (this.options.isExcluded(field)) {
                        this.UX.log(`Skipping field '${fieldName}' due to exclude rule (options)`);
                        continue;
                    }
                    headerRow.push(field.label);
                    let value;
                    try {
                        value = SfCore.generateValue(field);
                    }
                    catch (err) {
                        value = err instanceof Error ? err.message : String(err);
                    }
                    valueRow.push(value);
                }
                const sheetData = [];
                sheetData.push([...headerRow]);
                sheetData.push([...valueRow]);
                workbook.set(metaDataType, sheetData);
                schemas.add(schema.name);
            }
            catch (err) {
                this.UX.log(`FAILED: ${err instanceof Error ? err.message : String(err)}.`);
            }
        }
        const reportPathFlag = flags.report;
        const reportFilePath = this.resolveReportPath(reportPathFlag, Template.defaultReportPath);
        const ext = path.extname(reportFilePath);
        const fileName = reportFilePath.replace(ext, '');
        const reportPaths = [];
        for (const metadataName of workbook.keys()) {
            const filePath = `${fileName}.${metadataName}${ext}`;
            reportPaths.push(filePath);
            this.UX.log(`Writing ${filePath}`);
            await Utils.writeCSVFile(filePath, workbook.get(metadataName) ?? []);
        }
        // Write options JSON incase there have been structure changes since it was last saved.
        if (flags.options) {
            await this.options.save(flags.options);
        }
        return { reportPaths };
    }
}
//# sourceMappingURL=template.js.map
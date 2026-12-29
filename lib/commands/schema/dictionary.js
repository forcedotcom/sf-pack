import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import { SfTasks } from '../../helpers/sf-tasks.js';
import Utils from '../../helpers/utils.js';
import { OptionsFactory } from '../../helpers/options-factory.js';
import { Office } from '../../helpers/office.js';
import SchemaUtils from '../../helpers/schema-utils.js';
import SchemaOptions from '../../helpers/schema-options.js';
import { SfQuery } from '../../helpers/sf-query.js';
import Constants from '../../helpers/constants.js';
const DESCRIBE_CONCURRENCY = 5;
const IN_CHUNK_SIZE = 200;
export default class Dictionary extends CommandBase {
    static description = CommandBase.messages.getMessage('schema.dictionary.commandDescription');
    static defaultReportPath = 'DataDictionary-{ORG}.xlsx';
    static examples = [
        `$ sf schema dictionary -u myOrgAlias
    Generates a ${Dictionary.defaultReportPath.replace(/\{ORG\}/, 'myOrgAlias')} file from an Org's configured Object & Field metadata.`,
    ];
    static flags = {
        report: Flags.file({
            char: 'r',
            description: CommandBase.messages.getMessage('schema.dictionary.reportFlagDescription', [
                Dictionary.defaultReportPath,
            ]),
        }),
        namespaces: Flags.string({
            char: 'n',
            description: CommandBase.messages.getMessage('namespacesFlagDescription'),
        }),
        options: Flags.file({
            description: CommandBase.messages.getMessage('schema.dictionary.optionsFlagDescription'),
        }),
        tmpFile: Flags.file({
            char: 't',
            description: CommandBase.messages.getMessage('schema.dictionary.tmpFileFlagDescription'),
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    options;
    async runInternal() {
        const { flags } = await this.parse(Dictionary);
        // A missing options file is created with the defaults and the command stops
        let options;
        if (flags.options) {
            options = await this.loadOptionsFile(SchemaOptions, flags.options);
            if (!options) {
                return;
            }
        }
        else {
            options = await OptionsFactory.get(SchemaOptions);
            if (!options) {
                this.raiseError('Unable to read options file.');
            }
        }
        this.options = options;
        if (flags.tmpFile) {
            this.UX.log(`Writing Xlsx file from tmp file ${flags.tmpFile}...`);
            await this.writeDictionary(flags.tmpFile, flags.report);
            return;
        }
        const schemaTmpFile = `schema-${this.orgAlias}.tmp`;
        const sortedTypeNames = await this.getSortedTypeNames(flags.namespaces);
        // Create for writing - truncates if exists
        const fileStream = createWriteStream(schemaTmpFile, { flags: 'w' });
        // Capture stream errors (open/write failures) so they fail the command instead of crashing the process.
        let streamError;
        fileStream.on('error', (err) => {
            streamError = err;
        });
        let counter = 0;
        const schemas = new Set();
        const validationRuleName = 'validationRules';
        // Describe (and EntityDefinition/FieldDefinition lookups) run ahead with bounded concurrency, but the results are
        // consumed (logged and written) strictly in the original order.
        const needsEntityDefinition = Array.from(this.options.outputDefMap.keys()).some((name) => name !== validationRuleName && this.options.getEntityDefinitionFields(name).length > 0);
        const durableIds = needsEntityDefinition ? this.getDurableIds(sortedTypeNames) : null;
        const typeResults = [];
        const startTypes = (upTo) => {
            while (typeResults.length <= upTo && typeResults.length < sortedTypeNames.length) {
                typeResults.push(this.gatherType(sortedTypeNames[typeResults.length], durableIds, validationRuleName));
            }
        };
        for (const metaDataType of sortedTypeNames) {
            startTypes(counter + DESCRIBE_CONCURRENCY - 1);
            const typeResult = await typeResults[counter];
            this.UX.log(`Gathering (${++counter}/${sortedTypeNames.length}) ${metaDataType} schema...`);
            try {
                if (typeResult.describeFailed) {
                    if (!schemas.has(metaDataType)) {
                        schemas.add(metaDataType);
                        fileStream.write(`*${this.options.outputDefMap.keys().next().value}${Constants.EOL}`);
                        const err = typeResult.describeError;
                        fileStream.write(`${JSON.stringify([metaDataType, `ERROR: ${err instanceof Error ? err.message : String(err)}`])}${Constants.EOL}`);
                    }
                    continue;
                }
                const schema = typeResult.schema ?? null;
                if (!schema) {
                    throw new Error(`Unable to describe ${metaDataType}`);
                }
                // Avoid duplicates (Account)
                if (schemas.has(schema.name)) {
                    continue;
                }
                for (const name of this.options.outputDefMap.keys()) {
                    // These are addressed later
                    if (name === validationRuleName) {
                        continue;
                    }
                    fileStream.write(`*${name}${Constants.EOL}`);
                    const collection = schema[name];
                    if (!collection) {
                        continue;
                    }
                    let nameFieldIndex = null;
                    // First try and find a Name field
                    const outputDefs = this.options.outputDefMap.get(name) ?? [];
                    for (let index = 0; index < outputDefs.length; index++) {
                        const outputDef = outputDefs[index];
                        if (outputDef.includes(`|${SchemaUtils.CONTEXT_FIELD_NAME}`)) {
                            nameFieldIndex = index;
                            break;
                        }
                    }
                    const dynamicCode = this.options.getDynamicCode(name);
                    const schemaRows = new Map();
                    for (const row of SchemaUtils.getDynamicSchemaData(schema, dynamicCode, collection)) {
                        if (row.length !== 0) {
                            schemaRows.set(row[nameFieldIndex ?? 0], row);
                        }
                    }
                    // Query for Entity & Field Definition
                    const entityDefinitionFields = this.options.getEntityDefinitionFields(name);
                    const fieldDefinitionMap = this.fieldDefinitionResult(typeResult, name, entityDefinitionFields);
                    for (const [fieldName, row] of schemaRows) {
                        const fieldDefinitionRecord = fieldDefinitionMap.get(fieldName);
                        if (fieldDefinitionRecord != null && outputDefs) {
                            for (let index = 0; index < outputDefs.length; index++) {
                                const outputDef = outputDefs[index];
                                for (const entityDefinitionField of entityDefinitionFields) {
                                    if (outputDef.includes(`|${SchemaUtils.ENTITY_DEFINITION}.${entityDefinitionField}`)) {
                                        row[index] = fieldDefinitionRecord[entityDefinitionField];
                                    }
                                }
                            }
                        }
                        fileStream.write(`${JSON.stringify(row)}${Constants.EOL}`);
                    }
                }
                schemas.add(schema.name);
            }
            catch (err) {
                // Handle errors gracefully
                this.UX.log(`FAILED ${metaDataType}: ${err instanceof Error ? err.message : String(err)}.`);
            }
        }
        if (this.options.includeValidationRules) {
            this.UX.log(`Gathering ValidationRules...`);
            fileStream.write(`*${validationRuleName}${Constants.EOL}`);
            const defMap = this.options.getDefinitionMap(validationRuleName);
            const headerRow = Array.from(defMap.keys());
            const vrs = await SfQuery.getValidationRules(this.requiredOrg, true);
            if (!vrs) {
                this.raiseError('Unable to retrieve the ValidationRules.');
            }
            let vrIndex = 1;
            for (const vr of vrs) {
                this.UX.log(`Gathering (${vrIndex++}/${vrs.length}) ValidationRules...`);
                const vrRow = [];
                for (const header of headerRow) {
                    vrRow.push(vr[defMap.get(header)]);
                }
                fileStream.write(`${JSON.stringify(vrRow)}${Constants.EOL}`);
            }
        }
        fileStream.end();
        await finished(fileStream);
        if (streamError) {
            throw streamError;
        }
        await this.writeDictionary(schemaTmpFile, flags.report);
        // Clean up file at end
        await Utils.deleteFile(schemaTmpFile);
        // Write options JSON incase there have been structure changes since it was last saved.
        if (flags.options) {
            await this.options.save(flags.options);
        }
    }
    async writeDictionary(schemaTmpFile, reportPathFlag) {
        const workbookMap = new Map();
        const reportPath = path.resolve(reportPathFlag || Dictionary.defaultReportPath).replace(/\{ORG\}/, this.orgAlias ?? '');
        const invalidLines = [];
        this.UX.log('Preparing Data Dictionary');
        try {
            let sheetName = null;
            let sheet;
            for await (const line of Utils.readFileLines(schemaTmpFile)) {
                if (line.startsWith('*')) {
                    sheetName = line.substring(1);
                    const headers = this.options.getDefinitionHeaders(sheetName);
                    if (!headers) {
                        this.raiseError(`No definition headers found for sheet: ${sheetName}`);
                    }
                    sheet = workbookMap.get(sheetName);
                    if (!sheet) {
                        sheet = [[...headers]];
                        workbookMap.set(sheetName, sheet);
                    }
                    continue;
                }
                if (line.length > Constants.MAX_EXCEL_LENGTH) {
                    invalidLines.push(line);
                    continue;
                }
                if (!sheet) {
                    this.raiseError('Data Dictionary line found before a sheet name.');
                }
                sheet.push(JSON.parse(line));
            }
        }
        catch (err) {
            this.UX.log('Error Preparing Data Dictionary: ' + JSON.stringify(err instanceof Error ? err.message : String(err)));
            throw err;
        }
        if (invalidLines.length > 0) {
            this.UX.warn('Dictionary lines exceed max length for Excel: ');
            for (const line of invalidLines) {
                this.UX.warn(line);
            }
        }
        this.UX.log(`Writing Data Dictionary: ${reportPath}`);
        try {
            Office.writeXlxsWorkbook(workbookMap, reportPath);
        }
        catch (err) {
            this.UX.log('Error Writing Data Dictionary: ' + JSON.stringify(err instanceof Error ? err.message : String(err)));
            throw err;
        }
    }
    async getSortedTypeNames(includedNamespaces) {
        let typeNames;
        if (this.options.includeCustomObjectNames && this.options.includeCustomObjectNames.length > 0) {
            this.UX.log('Gathering CustomObject names from options');
            typeNames = new Set(this.options.includeCustomObjectNames);
        }
        else {
            // Are we including namespaces?
            const namespaces = includedNamespaces ? new Set(includedNamespaces.split(',')) : null;
            this.UX.log(`Gathering CustomObject names from Org: ${this.orgAlias}(${this.requiredOrg.getOrgId()})`);
            const objectMap = await SfTasks.listMetadatas(this.requiredOrg, ['CustomObject'], null, namespaces);
            typeNames = new Set();
            const customObjects = objectMap?.get('CustomObject');
            if (!customObjects) {
                this.raiseError('Unable to list the CustomObject metadata.');
            }
            for (const typeName of customObjects) {
                typeNames.add(typeName.fullName);
            }
        }
        if (this.options.excludeCustomObjectNames) {
            this.options.excludeCustomObjectNames.forEach((item) => typeNames.delete(item));
        }
        return Utils.sortArray(Array.from(typeNames));
    }
    // Gets the DurableId of each type with one EntityDefinition query per chunk of type names.
    async getDurableIds(typeNames) {
        const durableIds = new Map();
        try {
            for (let i = 0; i < typeNames.length; i += IN_CHUNK_SIZE) {
                const chunk = typeNames.slice(i, i + IN_CHUNK_SIZE);
                const records = await SfQuery.queryOrg(this.requiredOrg, `SELECT QualifiedApiName, DurableId FROM EntityDefinition WHERE QualifiedApiName ${SfQuery.getInClause(chunk)}`);
                for (const record of records) {
                    durableIds.set(String(record.QualifiedApiName), record.DurableId);
                }
            }
        }
        catch (err) {
            return err instanceof Error ? err : new Error(String(err));
        }
        return durableIds;
    }
    // Describes a type and (when needed) queries its FieldDefinitions. Never rejects.
    async gatherType(metaDataType, durableIds, validationRuleName) {
        const result = { describeFailed: false, fieldDefinitions: new Map() };
        try {
            result.schema = await SfTasks.describeObject(this.requiredOrg, metaDataType);
        }
        catch (err) {
            result.describeFailed = true;
            result.describeError = err;
            return result;
        }
        if (!result.schema || !durableIds) {
            return result;
        }
        for (const name of this.options.outputDefMap.keys()) {
            if (name === validationRuleName) {
                continue;
            }
            const entityDefinitionFields = this.options.getEntityDefinitionFields(name);
            if (entityDefinitionFields.length === 0 || !result.schema[name]) {
                continue;
            }
            try {
                const ids = await durableIds;
                if (ids instanceof Error) {
                    throw ids;
                }
                result.fieldDefinitions.set(name, {
                    map: await this.entityDefinitionValues(metaDataType, ids.get(metaDataType), entityDefinitionFields),
                });
            }
            catch (err) {
                result.fieldDefinitions.set(name, { error: err instanceof Error ? err : new Error(String(err)) });
            }
        }
        return result;
    }
    fieldDefinitionResult(typeResult, name, entityDefinitionFields) {
        if (entityDefinitionFields.length === 0) {
            return new Map();
        }
        const result = typeResult.fieldDefinitions.get(name);
        if (result?.error) {
            throw result.error;
        }
        return result?.map ?? new Map();
    }
    async entityDefinitionValues(sObjectName, durableId, fieldNames) {
        const valueMap = new Map();
        if (!sObjectName || !fieldNames || fieldNames.length === 0) {
            return valueMap;
        }
        if (!durableId) {
            throw new Error("Cannot read properties of undefined (reading 'DurableId')");
        }
        const query = `SELECT QualifiedApiName,${fieldNames.join(',')} FROM FieldDefinition where EntityDefinition.DurableID=${SfQuery.quote(durableId)} ORDER BY QualifiedApiName`;
        const records = await SfQuery.queryOrg(this.requiredOrg, query);
        for (const record of records) {
            valueMap.set(record.QualifiedApiName, record);
        }
        return valueMap;
    }
}
//# sourceMappingURL=dictionary.js.map
import * as vm from 'node:vm';
import path from 'node:path';

export default class SchemaUtils {
  public static ENTITY_DEFINITION = 'EntityDefinition';
  public static CONTEXT_FIELD = 'ctx';
  public static CONTEXT_FIELD_NAME = SchemaUtils.CONTEXT_FIELD + '.name';
  public static CONTEXT_SCHEMA = 'schema';

  private static dynamicContext: Record<string, unknown> = {
    getPicklistValues(fld: any): string[] {
      const values: string[] = [];
      if (fld.picklistValues) {
        for (const picklistValue of fld.picklistValues) {
          // Show inactive values
          values.push(`${picklistValue.active ? '' : '(-)'}${picklistValue.value as string}`);
        }
      }
      return values;
    },

    getPicklistDefaultValue(fld: any): string | undefined {
      if (fld.picklistValues) {
        for (const picklistValue of fld.picklistValues) {
          if (picklistValue.active && picklistValue.defaultValue) {
            return picklistValue.value as string;
          }
        }
      }
      return undefined;
    },
  };

  public static *getDynamicSchemaData( schema: any, dynamicCode: string, collection: any[] ): Generator<any, void, undefined> {
    if (!schema) {
      throw new Error('The schema argument cannot be null.');
    }
    if (!schema.fields) {
      throw new Error('The schema argument does not contains a fields member.');
    }
    if (!dynamicCode) {
      throw new Error('The dynamicCode argument cannot be null.');
    }

    if (!collection) {
      throw new Error('The collection argument cannot be null.');
    }
    // Compile once and reuse a single context, updating only the per-row variable.
    const script = new vm.Script(dynamicCode);
    const context = vm.createContext(SchemaUtils.dynamicContext) as Record<string, unknown>;
    context[SchemaUtils.CONTEXT_SCHEMA] = schema;
    for (const item of collection) {
      context[SchemaUtils.CONTEXT_FIELD] = item;
      const row = script.runInContext(context);
      yield row;
    }
  }

  public static getMetadataBaseName(metadataFilePath: string): string {
    const parts = path.basename(metadataFilePath).split('.');
    return parts.slice(0, parts.length - 1).join('.');
  }
}

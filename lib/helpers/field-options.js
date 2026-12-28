import { OptionsBase } from './options.js';
import { SfCore } from './sf-core.js';
export class FieldOptions extends OptionsBase {
    metaDataTypes = [];
    excludeRules;
    async loadDefaults() {
        this.metaDataTypes = [];
        this.excludeRules = new Map();
        this.excludeRules.set('createable', false);
        return Promise.resolve();
    }
    removeExcluded(fields) {
        if (fields) {
            if (this.excludeRules) {
                const included = [];
                for (const field of fields) {
                    if (!this.isExcluded(field)) {
                        included.push(field);
                    }
                }
                return included;
            }
        }
        return fields;
    }
    isExcluded(field) {
        if (field) {
            if (this.excludeRules) {
                for (const ruleAtt of this.excludeRules.keys()) {
                    const ruleValue = this.excludeRules.get(ruleAtt);
                    const attValue = field[ruleAtt];
                    if (ruleValue === attValue) {
                        return true;
                    }
                }
            }
            return false;
        }
        return false;
    }
    async deserialize(serializedOptions) {
        const options = JSON.parse(serializedOptions);
        this.metaDataTypes = options.metaDataTypes;
        if (options.excludeRules) {
            this.excludeRules = new Map(options.excludeRules);
        }
        return Promise.resolve();
    }
    async serialize() {
        return Promise.resolve(JSON.stringify({
            metaDataTypes: this.metaDataTypes ? this.metaDataTypes : [],
            excludeRules: Array.from(this.excludeRules.entries()),
        }, null, SfCore.jsonSpaces));
    }
}
//# sourceMappingURL=field-options.js.map
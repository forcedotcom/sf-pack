import { OptionsBase } from './options.js';
import { SfCore } from './sf-core.js';
export class XPathRule {
    name;
    xPath;
    values;
}
export class XPathOptions extends OptionsBase {
    rules;
    constructor() {
        super();
        this.rules = new Map();
    }
    async loadDefaults() {
        this.rules.set('force-app/main/default/profiles/*.profile-meta.xml', [
            {
                name: 'Bad FieldPermissions',
                xPath: "//*[local-name()='Profile']/*[local-name()='fieldPermissions']/*[local-name()='field']/text()",
                values: [
                    'Account.CleanStatus',
                    'Lead.CleanStatus',
                    'Account.DandbCompanyId',
                    'Lead.DandbCompanyId',
                    'Account.DunsNumber',
                    'Lead.CompanyDunsNumber',
                    'Account.NaicsCode',
                    'Account.NaicsDesc',
                    'Lead.PartnerAccountId',
                    'Account.YearStarted',
                    'Account.Tradestyle',
                ],
            },
            {
                name: 'Bad UserPermissions',
                xPath: "//*[local-name()='Profile']/*[local-name()='userPermissions']/*[local-name()='name']/text()",
                values: ['EnableCommunityAppLauncher', 'WorkDotComUserPerm', 'WorkCalibrationUser', 'CreateContentSpace'],
            },
        ]);
        return Promise.resolve();
    }
    async deserialize(serializedOptions) {
        if (!serializedOptions) {
            return Promise.resolve();
        }
        // The xpath options file is the bare array of rule entries
        this.rules = this.entriesToMap(JSON.parse(serializedOptions));
        return Promise.resolve();
    }
    async serialize() {
        return Promise.resolve(JSON.stringify(this.mapToEntries(this.rules), null, SfCore.jsonSpaces));
    }
}
//# sourceMappingURL=xpath-options.js.map
import { OptionsBase } from './options.js';
import { SfCore } from './sf-core.js';

export class XPathRule {
  public name: string | undefined;
  public xPath: string | undefined;
  public values: string[] | undefined;
}
export class XPathOptions extends OptionsBase {
  public rules: Map<string, XPathRule[]>;

  public constructor() {
    super();
    this.rules = new Map();
  }

  public async loadDefaults(): Promise<void> {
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

  protected async deserialize(serializedOptions: string): Promise<void> {
    if (!serializedOptions) {
      return Promise.resolve();
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const rules = new Map<string, XPathRule[]>(JSON.parse(serializedOptions));
    if (rules) {
      this.rules = rules;
    }
    return Promise.resolve();
  }

  protected async serialize(): Promise<string> {
    return Promise.resolve(JSON.stringify(Array.from(this.rules.entries()), null, SfCore.jsonSpaces));
  }

  
}

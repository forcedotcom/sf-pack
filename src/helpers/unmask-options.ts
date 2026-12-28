import { OptionsBase } from './options.js';
import { SfCore } from './sf-core.js';

export class UnmaskOptions extends OptionsBase {
  public static defaultUserQuery = 'SELECT Id, username, IsActive, Email FROM User';

  public sandboxes: Map<string, string[]>;

  public userQuery: string;

  public constructor() {
    super();
    this.sandboxes = new Map();
    this.userQuery = UnmaskOptions.defaultUserQuery;
  }

  public async deserialize(serializedOptions: string): Promise<void> {
    if (!serializedOptions) {
      return Promise.resolve();
    }
    const options = JSON.parse(serializedOptions);
    const sandboxes: Map<string, string[]> = options.sandboxes;
    if (sandboxes) {
      this.sandboxes = new Map(sandboxes);
    }
    if (options.userQuery) {
      this.userQuery = options.userQuery;
    }
    return Promise.resolve();
  }

  public async serialize(): Promise<string> {
    return Promise.resolve(JSON.stringify(
      {
        userQuery: this.userQuery,
        sandboxes: Array.from(this.sandboxes.entries()),
      },
      null,
      SfCore.jsonSpaces
    ));
  }

  public async loadDefaults(): Promise<void> {
    this.userQuery = UnmaskOptions.defaultUserQuery;
    this.sandboxes.set('SNDBX1', ['test.user@salesforce.com.sndbx1']);
    this.sandboxes.set('SNDBX2', ['test.user@salesforce.com.sndbx2']);
    this.sandboxes.set('SNDBX3', ['test.user@salesforce.com.sndbx3']);
    return Promise.resolve();
  }
}

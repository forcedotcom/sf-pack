import { Flags } from '@salesforce/sf-plugins-core';
import { StateAggregator } from '@salesforce/core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';
import Utils from '../../../helpers/utils.js';
import { UnmaskOptions } from '../../../helpers/unmask-options.js';

export type UnmaskResult = {
  unmasked: string[];
  failed: Array<{ username: string; error: string }>;
  notFound: string[];
};

export default class Unmask extends CommandBase<UnmaskResult> {
  public static description = CommandBase.messages.getMessage('admin.user.unmask.commandDescription');

  public static examples = [
    `$ sf admin user unmask -u myOrgAlias -l 'user1@sf.com, user2@sf.com, user3@sf.com'
    Removes the .invalid extension from the email address associated to the list of specified users in the specified Org.`,
    `$ sf admin user unmask -u myOrgAlias --options qa-users.json
    Removes the .invalid extension from the email address associated to the list of users in the specified options file in the specified Org.`,
  ];

  public static readonly flags = {
    userList: Flags.string({
      char: 'l',
      description: CommandBase.messages.getMessage('admin.user.unmask.userListFlagDescription'),
    }),
    options: Flags.file({
      // -f/--userFile are the previous names, kept so existing scripts keep working
      aliases: ['userFile'],
      charAliases: ['f'],
      deprecateAliases: true,
      description: CommandBase.messages.getMessage('admin.user.unmask.optionsFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<UnmaskResult | undefined> {
    const { flags } = await this.parse(Unmask);
    this.UX.log('Unmasking users...');

    let usernames: string[] | null = null;
    let options = new UnmaskOptions();

    if (flags.userList) {
      usernames = flags.userList
        .split(',')
        .map((u: string) => u.trim())
        .filter((u: string) => u.length > 0);
    } else if (flags.options) {
      // A missing options file is created with the defaults and the command stops
      const loadedOptions = await this.loadOptionsFile(UnmaskOptions, flags.options as string);
      if (!loadedOptions) {
        return;
      }
      options = loadedOptions;
      // Sandbox keys may be the username or any alias of the org (orgAlias is actually the username)
      const username = this.orgAlias as string;
      const orgNames = new Set<string>([username?.toUpperCase()]);
      if (username) {
        const aliases = (await StateAggregator.getInstance()).aliases.getAll(username);
        for (const alias of aliases ?? []) {
          orgNames.add(alias.toUpperCase());
        }
      }
      for (const [org, orgUsers] of options.sandboxes) {
        if (orgNames.has(org.toUpperCase())) {
          usernames = (orgUsers ?? []).map((u: string) => u.trim()).filter((u: string) => u.length > 0);
          break;
        }
      }
    }

    if (!options.userQuery) {
      this.raiseError('No userQuery defined.');
    }

    if (!usernames || usernames.length === 0) {
      this.raiseError('No usernames specified.');
    }

    this.UX.log('Retrieving Users...');
    if (!options.userQuery.endsWith(' ')) {
      options.userQuery += ' ';
    }
    if (!options.userQuery.toUpperCase().includes('WHERE')) {
      options.userQuery += 'WHERE';
    } else {
      options.userQuery += 'AND';
    }
    const query = `${options.userQuery} Username ${SfQuery.getInClause(usernames) as string}`;

    this.UX.log('');
    this.UX.log('User Query:');
    this.UX.log(query);
    this.UX.log('');

    const foundMap = new Map<boolean, string[]>();
    foundMap.set(true, []);
    foundMap.set(false, []);
    const unmaskUsers: any[] = [];

    const users = await SfQuery.queryOrg(this.requiredOrg, query);

    this.UX.log('User Query Results:');
    for (const username of usernames) {
      let found = false;
      for (const user of users) {
        if (username === user.Username) {
          found = true;
          if (user.Email.endsWith('.invalid')) {
            unmaskUsers.push(user);
          }
          break;
        }
      }
      foundMap.get(found)?.push(username);
    }

    for (const [found, names] of foundMap.entries()) {
      this.UX.log(`${found ? 'Found' : 'NOT Found'}:`);
      for (const name of names) {
        this.UX.log(`\t${name}`);
      }
    }
    const notFound = foundMap.get(false) ?? [];
    if (notFound.length > 0) {
      this.gotError = true;
      this.warn(`Users not found: ${notFound.join(', ')}`);
    }

    const unmasked: string[] = [];
    const failed: Array<{ username: string; error: string }> = [];

    if (!unmaskUsers || unmaskUsers.length === 0) {
      this.UX.log('No Masked Users Found.');
      return { unmasked, failed, notFound };
    }

    const records: Array<{ Id: string; Email: string }> = [];
    for (const user of unmaskUsers) {
      user.newEmail = Utils.unmaskEmail(user.Email as string);
      records.push({ Id: user.Id as string, Email: user.newEmail as string });
    }

    this.UX.log('Unmasking Users...');
    // allowRecursive: jsforce splits more than 200 records into several requests
    const results = await this.requiredOrg
      .getConnection()
      .sobject('User')
      .update(records, { allOrNone: false, allowRecursive: true });
    for (const result of results) {
      for (const user of unmaskUsers) {
        if (user.Id === result.id) {
          if (result.success) {
            this.UX.log(`${user.Username as string} ${user.Email as string} => ${user.newEmail as string}`);
            unmasked.push(user.Username as string);
          } else {
            this.gotError = true;
            this.UX.log(`${user.Username as string} ${user.Email as string}`);
            const messages: string[] = [];
            for (const error of (result.errors ?? []) as unknown[]) {
              const text =
                typeof error === 'string' ? error : ((error as { message?: string })?.message ?? JSON.stringify(error));
              messages.push(text);
              this.UX.log(`	=> ${text}`);
            }
            this.warn(`Failed to unmask ${user.Username as string}: ${messages.join('; ')}`);
            failed.push({ username: user.Username as string, error: messages.join('; ') });
          }
          break;
        }
      }
    }
    return { unmasked, failed, notFound };
  }
}

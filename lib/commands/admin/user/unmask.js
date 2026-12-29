import { Flags } from '@salesforce/sf-plugins-core';
import { StateAggregator } from '@salesforce/core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';
import { SfClient } from '../../../helpers/sf-client.js';
import Utils from '../../../helpers/utils.js';
import { RestAction } from '../../../helpers/utils.js';
import { UnmaskOptions } from '../../../helpers/unmask-options.js';
export default class Unmask extends CommandBase {
    static description = CommandBase.messages.getMessage('admin.user.unmask.commandDescription');
    static examples = [
        `$ sf admin user unmask -u myOrgAlias -l 'user1@sf.com, user2@sf.com, user3@sf.com'
    Removes the .invalid extension from the email address associated to the list of specified users in the specified Org.`,
        `$ sf admin user unmask -u myOrgAlias --options qa-users.json
    Removes the .invalid extension from the email address associated to the list of users in the specified options file in the specified Org.`,
    ];
    static flags = {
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
    async runInternal() {
        const { flags } = await this.parse(Unmask);
        this.UX.log('Unmasking users...');
        let usernames = null;
        let options = new UnmaskOptions();
        if (flags.userList) {
            usernames = flags.userList
                .split(',')
                .map((u) => u.trim())
                .filter((u) => u.length > 0);
        }
        else if (flags.options) {
            // A missing options file is created with the defaults and the command stops
            const loadedOptions = await this.loadOptionsFile(UnmaskOptions, flags.options);
            if (!loadedOptions) {
                return;
            }
            options = loadedOptions;
            // Sandbox keys may be the username or any alias of the org (orgAlias is actually the username)
            const username = this.orgAlias;
            const orgNames = new Set([username?.toUpperCase()]);
            if (username) {
                const aliases = (await StateAggregator.getInstance()).aliases.getAll(username);
                for (const alias of aliases ?? []) {
                    orgNames.add(alias.toUpperCase());
                }
            }
            for (const [org, orgUsers] of options.sandboxes) {
                if (orgNames.has(org.toUpperCase())) {
                    usernames = (orgUsers ?? []).map((u) => u.trim()).filter((u) => u.length > 0);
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
        }
        else {
            options.userQuery += 'AND';
        }
        const query = `${options.userQuery} Username ${SfQuery.getInClause(usernames)}`;
        this.UX.log('');
        this.UX.log('User Query:');
        this.UX.log(query);
        this.UX.log('');
        const foundMap = new Map();
        foundMap.set(true, []);
        foundMap.set(false, []);
        const unmaskUsers = [];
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
        if (!unmaskUsers || unmaskUsers.length === 0) {
            this.UX.log('No Masked Users Found.');
            return;
        }
        const patchObj = {
            allOrNone: false,
            records: [],
        };
        for (const user of unmaskUsers) {
            user.newEmail = Utils.unmaskEmail(user.Email);
            patchObj.records.push({
                attributes: { type: 'User' },
                id: user.Id,
                Email: user.newEmail,
            });
        }
        if (patchObj.records.length !== 0) {
            this.UX.log('Unmasking Users...');
            const sfClient = new SfClient(this.requiredOrg);
            const results = await sfClient.doComposite(RestAction.PATCH, patchObj);
            for (const result of results.getContent()) {
                for (const user of unmaskUsers) {
                    if (user.Id === result.id) {
                        if (result.success) {
                            this.UX.log(`${user.Username} ${user.Email} => ${user.newEmail}`);
                        }
                        else {
                            this.gotError = true;
                            this.UX.log(`${user.Username} ${user.Email}`);
                            const messages = [];
                            for (const error of result.errors ?? []) {
                                const text = typeof error === 'string'
                                    ? error
                                    : error?.message ?? JSON.stringify(error);
                                messages.push(text);
                                this.UX.log(`\t=> ${text}`);
                            }
                            this.warn(`Failed to unmask ${user.Username}: ${messages.join('; ')}`);
                        }
                        break;
                    }
                }
            }
        }
    }
}
//# sourceMappingURL=unmask.js.map
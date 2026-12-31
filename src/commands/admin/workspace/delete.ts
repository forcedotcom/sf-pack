import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfTasks } from '../../../helpers/sf-tasks.js';
import { SfQuery } from '../../../helpers/sf-query.js';

export type WorkspaceDeleteResult = {
  deleted: string[];
  failed: Array<{ username: string; error: string }>;
};

export default class Delete extends CommandBase<WorkspaceDeleteResult> {
  public static description = CommandBase.messages.getMessage('admin.workspace.delete.commandDescription');

  public static examples = [
    `$ sf admin workspace delete -u myOrgAlias
    Deletes the Developer Console IDEWorkspace objects for the specified target username (-u).`,
    `$ sf admin workspace delete -u myOrgAlias -l 'user1@sf.com, user2@sf.com, user3@sf.com'
    Deletes the Developer Console IDEWorkspace objects for the specified list of users (-l).`,
  ];

  public static readonly flags = {
    userList: Flags.string({
      char: 'l',
      description: CommandBase.messages.getMessage('admin.workspace.delete.userListFlagDescription'),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<WorkspaceDeleteResult> {
    const { flags } = await this.parse(Delete);
    const usernames: string[] = [];
    if (flags.userList) {
      for (const username of flags.userList.split(',')) {
        usernames.push((username as string).trim());
      }
    } else {
      const orgInfo = await SfTasks.getOrgInfo(this.requiredOrg);
      if (!orgInfo?.username) {
        this.raiseError('Unable to determine the org username.');
      }
      usernames.push(orgInfo.username);
    }

    if (!usernames || usernames.length === 0) {
      this.raiseError('No usernames specified.');
    }

    this.UX.log('Deleting Workspaces for users:');
    this.UX.log(`\t${usernames.join(',')}`);

    // https://help.salesforce.com/articleView?id=000332898&type=1&mode=1
    const tooling = this.requiredOrg.getConnection().tooling;
    const deleted: string[] = [];
    const failed: Array<{ username: string; error: string }> = [];
    for (const username of usernames) {
      const query = `SELECT Id FROM IDEWorkspace WHERE CreatedById IN (SELECT Id FROM User WHERE Username = ${SfQuery.quote(username)})`;
      const workspaceRecords = await SfQuery.queryOrg(this.requiredOrg, query, true);
      if (!workspaceRecords || workspaceRecords.length === 0) {
        this.UX.log(`No workspaces found for user: '${username}'.`);
        continue;
      }
      try {
        // One DELETE per workspace (stops at the first failure), as the Tooling API collections endpoint is not relied on
        for (const record of workspaceRecords) {
          const id = record.Id as string;
          const result = await tooling.sobject('IDEWorkspace').destroy(id);
          if (!result.success) {
            const errors = (result.errors ?? []) as unknown[];
            throw new Error(
              errors.map((e) => (typeof e === 'string' ? e : ((e as { message?: string })?.message ?? JSON.stringify(e)))).join('; ') ||
                `Unable to delete ${id}`
            );
          }
          this.UX.log(`Deleted Workspace(${id}) for user: '${username}'.`);
          deleted.push(id);
        }
      } catch (err) {
        this.gotError = true;
        failed.push({ username, error: err instanceof Error ? err.message : String(err) });
        this.warn(`Error Deleting Workspace(s) (${JSON.stringify(workspaceRecords)}) for user: '${username}'.`);
      }
    }
    return { deleted, failed };
  }
}

import { Record } from '@jsforce/jsforce-node';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';

const QUERY_CHUNK_SIZE = 200;

export type AccessResult = {
  reportPath: string;
  sheets: string[];
};

export default class Access extends CommandBase<AccessResult> {
  public static description = CommandBase.messages.getMessage('admin.user.access.commandDescription');

  public static defaultReportPath = 'UserAccess-{ORG}.xlsx';

  public static examples = [
    `$ sf admin user access -u myOrgAlias
    Creates a report ${Access.defaultReportPath.replace(
      /\{ORG\}/,
      'myOrgAlias'
    )} on User access to all the Apps based on PermissionSets and Profiles.`,
    `$ sf admin user access -u myOrgAlias -l 'Sales','Platform'
    Creates a report ${Access.defaultReportPath.replace(
      /\{ORG\}/,
      'myOrgAlias'
    )} on User access to the specified Apps based on PermissionSets and Profiles.`,
  ];

  public static readonly flags = {
    appList: Flags.string({
      char: 'l',
      description: CommandBase.messages.getMessage('admin.user.access.appListFlagDescription'),
    }),
    report: Flags.string({
      char: 'r',
      description: CommandBase.messages.getMessage('admin.user.access.reportFlagDescription', [
        Access.defaultReportPath,
      ]),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  /**
   * Gets the PermissionSetAssignments for each app. The callbacks are invoked once with all the ids (the
   * callbacks are responsible for chunking) and the results are grouped in memory by SetupEntityId / PermissionSetId.
   */
  public static async getAppAccess(
    appMenuItems: any[],
    permissionSetMap: Map<string, any>,
    getSetupEntityAccessCallback: (items: Array<{ id: string; label: string }>) => Promise<any[]>,
    getPermissionSetAssignmentCallback: (items: Array<{ id: string; label: string }>) => Promise<any[]>
  ): Promise<Map<string, any[]>> {
    const appAccessByAppLabel = new Map<string, any[]>();

    const apps = appMenuItems.map((appMenuItem) => ({
      id: String(appMenuItem.ApplicationId),
      label: String(appMenuItem.Label),
    }));
    const uniqueApps = [...new Map(apps.map((app) => [app.id, app])).values()];
    const setupEntityAccesses = uniqueApps.length > 0 ? await getSetupEntityAccessCallback(uniqueApps) : [];
    const accessesByAppId = new Map<string, any[]>();
    for (const setupEntityAccess of setupEntityAccesses) {
      const appId = Access.idKey(setupEntityAccess.SetupEntityId);
      let accesses = accessesByAppId.get(appId);
      if (!accesses) {
        accesses = [];
        accessesByAppId.set(appId, accesses);
      }
      accesses.push(setupEntityAccess);
    }

    // Only the PermissionSets that grant access to an App are needed
    const neededPermissionSets = new Map<string, { id: string; label: string }>();
    for (const app of apps) {
      for (const setupEntityAccess of accessesByAppId.get(Access.idKey(app.id)) ?? []) {
        const permissionSet = permissionSetMap.get(String(setupEntityAccess.ParentId));
        if (permissionSet && !neededPermissionSets.has(permissionSet.Id as string)) {
          neededPermissionSets.set(permissionSet.Id as string, {
            id: permissionSet.Id as string,
            label: permissionSet.Label as string,
          });
        }
      }
    }

    const assignmentsByPermissionSetId = new Map<string, any[]>();
    for (const id of neededPermissionSets.keys()) {
      assignmentsByPermissionSetId.set(Access.idKey(id), []);
    }
    if (neededPermissionSets.size > 0) {
      const assignments = await getPermissionSetAssignmentCallback([...neededPermissionSets.values()]);
      for (const assignment of assignments) {
        assignmentsByPermissionSetId.get(Access.idKey(assignment.PermissionSetId))?.push(assignment);
      }
    }

    for (const app of apps) {
      for (const setupEntityAccess of accessesByAppId.get(Access.idKey(app.id)) ?? []) {
        const permissionSet = permissionSetMap.get(String(setupEntityAccess.ParentId));
        if (!permissionSet) {
          continue;
        }
        if (!appAccessByAppLabel.has(app.label)) {
          appAccessByAppLabel.set(app.label, []);
        }
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        appAccessByAppLabel.get(app.label)?.push(...(assignmentsByPermissionSetId.get(Access.idKey(permissionSet.Id)) ?? []));
      }
    }
    return appAccessByAppLabel;
  }

  // Salesforce Ids may be returned in 15 or 18 character form; the first 15 are unique
  private static idKey(id: unknown): string {
    return String(id).slice(0, 15);
  }

  private static chunk<T>(items: T[]): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += QUERY_CHUNK_SIZE) {
      chunks.push(items.slice(i, i + QUERY_CHUNK_SIZE));
    }
    return chunks;
  }

  protected async runInternal(): Promise<AccessResult> {
    const { flags } = await this.parse(Access);
    let apps: string[] | null = null;
    if (flags.appList) {
      apps = flags.appList.split(',');
    }

    this.UX.log('Getting PermissionSets...');
    const query3 = 'SELECT Id, Label FROM PermissionSet';
    const permissionSets = await SfQuery.queryOrg(this.requiredOrg, query3);
    const permissionSetMap = new Map<string, any>();
    for (const permissionSet of permissionSets) {
      permissionSetMap.set(permissionSet.Id as string, permissionSet);
    }

    let query = 'SELECT Id, ApplicationId, Name, Label FROM AppMenuItem';
    if (apps && apps.length > 0) {
      const appsFilter = apps.map((app) => SfQuery.quote(app)).join(',');
      query += ` WHERE Label IN (${appsFilter})`;
      this.UX.log(`Getting Specific App Access: ${appsFilter}`);
    } else {
      this.UX.log('Getting All App Access');
    }
    const appMenuItems = await SfQuery.queryOrg(this.requiredOrg, query);

    const getSetupEntityAccessCallBack = async (items: Array<{ id: string; label: string }>): Promise<Record[]> => {
      for (const { id, label } of items) {
        this.UX.log(`Getting permissions for App: ${label}<${id}>`);
      }
      const results: Record[] = [];
      for (const chunk of Access.chunk(items)) {
        results.push(
          ...(await SfQuery.queryOrg(
            this.requiredOrg,
            'SELECT Id, SetupEntityId, ParentId ' +
              'FROM SetupEntityAccess ' +
              `WHERE SetupEntityType = 'TabSet' AND SetupEntityId ${SfQuery.getInClause(chunk.map((i) => i.id)) as string}`
          ))
        );
      }
      return results;
    };

    const getPermissionSetAssignmentCallback = async (items: Array<{ id: string; label: string }>): Promise<any[]> => {
      for (const { id, label } of items) {
        this.UX.log(`Getting Users for PermissionSet: ${label}<${id}>`);
      }
      const results: any[] = [];
      for (const chunk of Access.chunk(items)) {
        results.push(
          ...(await SfQuery.queryOrg(
            this.requiredOrg,
            'SELECT Id, PermissionSetId, PermissionSet.Label, PermissionSet.ProfileId, ' +
              'PermissionSet.Profile.Name, AssigneeId, Assignee.Username, ExpirationDate ' +
              'FROM PermissionSetAssignment ' +
              `WHERE PermissionSetId ${SfQuery.getInClause(chunk.map((i) => i.id)) as string}`
          ))
        );
      }
      return results;
    };

    const appAccessByAppLabel = await Access.getAppAccess(
      appMenuItems,
      permissionSetMap,
      getSetupEntityAccessCallBack,
      getPermissionSetAssignmentCallback
    );

    // create a workbook with a Tab for each App
    const workbookMap = new Map<string, string[][]>();
    try {
      const reportPath = this.resolveReportPath(flags.report as string, Access.defaultReportPath);
      this.UX.log(`Writing Report: ${reportPath}`);
      for (const appLabel of appAccessByAppLabel.keys()) {
        const sheet: string[][] = [
          [
            'Username',
            'User Id',
            'PermissionSet Label',
            'PermissionSet Id',
            'Profile Label',
            'Profile Id',
            'Expiration Date',
          ],
        ];
        for (const permissionSetAssignment of appAccessByAppLabel.get(appLabel) ?? []) {
          sheet.push([
            permissionSetAssignment.Assignee?.Username as string,
            permissionSetAssignment.AssigneeId as string,
            permissionSetAssignment.PermissionSet?.Label as string,
            permissionSetAssignment.PermissionSetId as string,
            permissionSetAssignment.PermissionSet?.Profile?.Name as string,
            permissionSetAssignment.PermissionSet?.ProfileId as string,
            permissionSetAssignment.ExpirationDate as string,
          ]);
        }
        workbookMap.set(appLabel, sheet);
      }
      this.writeWorkbook(workbookMap, reportPath);
      return { reportPath, sheets: [...workbookMap.keys()].map((n) => n.slice(0, 31)) };
    } catch (err) {
      this.UX.log('Error Writing XLSX Report: ' + JSON.stringify(err instanceof Error ? err.message : String(err)));
      this.UX.log('Report: ' + JSON.stringify(Object.fromEntries(workbookMap)));
      throw err;
    }
  }
}

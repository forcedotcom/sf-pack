import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';
import { Office } from '../../../helpers/office.js';
const QUERY_CHUNK_SIZE = 200;
export default class Access extends CommandBase {
    static description = CommandBase.messages.getMessage('admin.user.access.commandDescription');
    static defaultReportPath = 'UserAccess-{ORG}.xlsx';
    static examples = [
        `$ sf admin user access -u myOrgAlias
    Creates a report ${Access.defaultReportPath.replace(/\{ORG\}/, 'myOrgAlias')} on User access to all the Apps based on PermissionSets and Profiles.`,
        `$ sf admin user access -u myOrgAlias -l 'Sales','Platform'
    Creates a report ${Access.defaultReportPath.replace(/\{ORG\}/, 'myOrgAlias')} on User access to the specified Apps based on PermissionSets and Profiles.`,
    ];
    static flags = {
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
    static async getAppAccess(appMenuItems, permissionSetMap, getSetupEntityAccessCallback, getPermissionSetAssignmentCallback) {
        const appAccessByAppLabel = new Map();
        const apps = appMenuItems.map((appMenuItem) => ({
            id: String(appMenuItem.ApplicationId),
            label: String(appMenuItem.Label),
        }));
        const uniqueApps = [...new Map(apps.map((app) => [app.id, app])).values()];
        const setupEntityAccesses = uniqueApps.length > 0 ? await getSetupEntityAccessCallback(uniqueApps) : [];
        const accessesByAppId = new Map();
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
        const neededPermissionSets = new Map();
        for (const app of apps) {
            for (const setupEntityAccess of accessesByAppId.get(Access.idKey(app.id)) ?? []) {
                const permissionSet = permissionSetMap.get(String(setupEntityAccess.ParentId));
                if (permissionSet && !neededPermissionSets.has(permissionSet.Id)) {
                    neededPermissionSets.set(permissionSet.Id, {
                        id: permissionSet.Id,
                        label: permissionSet.Label,
                    });
                }
            }
        }
        const assignmentsByPermissionSetId = new Map();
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
    static idKey(id) {
        return String(id).slice(0, 15);
    }
    static chunk(items) {
        const chunks = [];
        for (let i = 0; i < items.length; i += QUERY_CHUNK_SIZE) {
            chunks.push(items.slice(i, i + QUERY_CHUNK_SIZE));
        }
        return chunks;
    }
    async runInternal() {
        const { flags } = await this.parse(Access);
        let apps = null;
        if (flags.appList) {
            apps = flags.appList.split(',');
        }
        this.UX.log('Getting PermissionSets...');
        const query3 = 'SELECT Id, Label FROM PermissionSet';
        const permissionSets = await SfQuery.queryOrg(this.requiredOrg, query3);
        const permissionSetMap = new Map();
        for (const permissionSet of permissionSets) {
            permissionSetMap.set(permissionSet.Id, permissionSet);
        }
        let query = 'SELECT Id, ApplicationId, Name, Label FROM AppMenuItem';
        if (apps && apps.length > 0) {
            const appsFilter = apps.map((app) => SfQuery.quote(app)).join(',');
            query += ` WHERE Label IN (${appsFilter})`;
            this.UX.log(`Getting Specific App Access: ${appsFilter}`);
        }
        else {
            this.UX.log('Getting All App Access');
        }
        const appMenuItems = await SfQuery.queryOrg(this.requiredOrg, query);
        const getSetupEntityAccessCallBack = async (items) => {
            for (const { id, label } of items) {
                this.UX.log(`Getting permissions for App: ${label}<${id}>`);
            }
            const results = [];
            for (const chunk of Access.chunk(items)) {
                results.push(...(await SfQuery.queryOrg(this.requiredOrg, 'SELECT Id, SetupEntityId, ParentId ' +
                    'FROM SetupEntityAccess ' +
                    `WHERE SetupEntityType = 'TabSet' AND SetupEntityId ${SfQuery.getInClause(chunk.map((i) => i.id))}`)));
            }
            return results;
        };
        const getPermissionSetAssignmentCallback = async (items) => {
            for (const { id, label } of items) {
                this.UX.log(`Getting Users for PermissionSet: ${label}<${id}>`);
            }
            const results = [];
            for (const chunk of Access.chunk(items)) {
                results.push(...(await SfQuery.queryOrg(this.requiredOrg, 'SELECT Id, PermissionSetId, PermissionSet.Label, PermissionSet.ProfileId, ' +
                    'PermissionSet.Profile.Name, AssigneeId, Assignee.Username, ExpirationDate ' +
                    'FROM PermissionSetAssignment ' +
                    `WHERE PermissionSetId ${SfQuery.getInClause(chunk.map((i) => i.id))}`)));
            }
            return results;
        };
        const appAccessByAppLabel = await Access.getAppAccess(appMenuItems, permissionSetMap, getSetupEntityAccessCallBack, getPermissionSetAssignmentCallback);
        // create a workbook with a Tab for each App
        const workbookMap = new Map();
        try {
            const reportPath = path.resolve(flags.report || Access.defaultReportPath).replace(/\{ORG\}/, this.orgAlias ?? '');
            this.UX.log(`Writing Report: ${reportPath}`);
            for (const appLabel of appAccessByAppLabel.keys()) {
                const sheet = [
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
                        permissionSetAssignment.Assignee?.Username,
                        permissionSetAssignment.AssigneeId,
                        permissionSetAssignment.PermissionSet?.Label,
                        permissionSetAssignment.PermissionSetId,
                        permissionSetAssignment.PermissionSet?.Profile?.Name,
                        permissionSetAssignment.PermissionSet?.ProfileId,
                        permissionSetAssignment.ExpirationDate,
                    ]);
                }
                workbookMap.set(appLabel, sheet);
            }
            Office.writeXlxsWorkbook(workbookMap, reportPath);
        }
        catch (err) {
            this.UX.log('Error Writing XLSX Report: ' + JSON.stringify(err instanceof Error ? err.message : String(err)));
            this.UX.log('Report: ' + JSON.stringify(Object.fromEntries(workbookMap)));
            throw err;
        }
    }
}
//# sourceMappingURL=access.js.map
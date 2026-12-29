import { Org } from '@salesforce/core';
import { Record } from '@jsforce/jsforce-node';
export declare class SfEntity {
    id: string;
    parentId: string;
    name: string;
}
export declare class SfSetupEntityAccess {
    setupEntityId: string;
    setupEntityType: string;
}
export declare class SfFolder extends SfEntity {
    developerName: string;
    type: string;
}
export declare class SfPermissionSet extends SfEntity {
    isOwnedByProfile: boolean;
    profileName: string;
}
export declare abstract class SfPermission extends SfEntity {
    permissionsEdit: boolean;
    permissionsRead: boolean;
    abstract permissionType: string;
}
export declare class SfFieldPermission extends SfPermission {
    permissionType: string;
    field: string;
}
export declare class SfObjectPermission extends SfPermission {
    permissionType: string;
    permissionsCreate: boolean;
    permissionsDelete: boolean;
    permissionsModifyAllRecords: boolean;
    permissionsViewAllRecords: boolean;
}
export declare class SfCodeCoverage {
    codeCoverage: SfCodeCoverageItem[];
    totalCoveredLines: number;
    totalUncoveredLines: number;
    codeCoveragePercent: number;
    constructor();
    calculateCodeCoverage(): void;
}
export declare class SfCodeCoverageItem extends SfEntity {
    coveredLines: number[];
    uncoveredLines: number[];
    constructor();
    getCodeCoveragePercent(): number;
}
export declare class SfValidationRule extends SfEntity {
    active: boolean;
    errorMessage: string;
    description: string;
    errorConditionFormula: string;
    errorDisplayField: string;
}
export declare class SfQuery {
    static getCustomApplications(org: Org): Promise<SfEntity[] | null>;
    static getSetupEntityTypes(org: Org): Promise<string[] | null>;
    static getFolders(org: Org): Promise<SfFolder[] | null>;
    static getPermissions(org: Org): Promise<Map<string, SfPermissionSet> | null>;
    static getObjectPermissions(org: Org, customObjectTypeName: string): Promise<SfObjectPermission[] | null>;
    static getFieldPermissions(org: Org, customObjectTypeName: string): Promise<SfFieldPermission[] | null>;
    static getSetupEntityAccessForTypes(org: Org, setupEntityTypeNames: string[]): Promise<SfSetupEntityAccess[] | null>;
    static queryOrg(org: Org, query: string, isToolingAPIQuery?: boolean | undefined, allRows?: boolean | undefined, maxFetch?: number | undefined): Promise<Record[]>;
    static getApexTestClasses(org: Org, namespacePrefixes?: string[]): Promise<SfEntity[] | null>;
    static getCodeCoverage(org: Org): Promise<SfCodeCoverage | null>;
    static getValidationRules(org: Org, includeLogic?: boolean): Promise<SfValidationRule[] | null>;
    static waitForRecordCount(org: Org, query: string, recordCount?: number, maxWaitSeconds?: number, sleepMilliseconds?: number): AsyncGenerator<number, void, void>;
    static waitForApexTests(org: Org, parentJobId: string | null, waitCountMaxSeconds?: number): AsyncGenerator<number, number | null, void>;
    static getInClause(values?: string[], isValueNumeric?: boolean): string | null;
}

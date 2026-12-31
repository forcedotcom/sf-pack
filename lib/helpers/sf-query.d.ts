import { Org } from '@salesforce/core';
import { Record } from '@jsforce/jsforce-node';
export declare class SfEntity {
    id: string;
    parentId: string;
    name: string;
}
export declare class SfFolder extends SfEntity {
    developerName: string;
    type: string;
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
    static quote(value: string): string;
    static getFolders(org: Org): Promise<SfFolder[] | null>;
    static queryOrg(org: Org, query: string, isToolingAPIQuery?: boolean | undefined, allRows?: boolean | undefined): Promise<Record[]>;
    static getCodeCoverage(org: Org): Promise<SfCodeCoverage | null>;
    static getValidationRules(org: Org, includeLogic?: boolean): Promise<SfValidationRule[] | null>;
    static waitForRecordCount(org: Org, query: string, recordCount?: number, maxWaitSeconds?: number, sleepMilliseconds?: number): AsyncGenerator<number, void, void>;
    static waitForApexTests(org: Org, parentJobId: string | null, waitCountMaxSeconds?: number): AsyncGenerator<number, number | null, void>;
    static getInClause(values?: string[], isValueNumeric?: boolean): string | null;
}

import { CommandBase } from '../../helpers/command-base.js';
import { ObjectDetail, FieldDetail, PermissionSet, MetadataDetail } from '../../helpers/sf-permission.js';
export type PermissionsResult = {
    reportPath: string;
    sheets: string[];
};
export default class Permissions extends CommandBase<PermissionsResult> {
    static defaultReportPath: string;
    static defaultMetadataFolders: string[];
    static description: string;
    static examples: string[];
    static readonly flags: {
        source: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        report: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
        folders: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected objectMetadata: Map<string, ObjectDetail>;
    protected fieldMetadata: Map<string, FieldDetail>;
    protected permissions: Map<string, PermissionSet>;
    protected static getPermissionKey(permSet: PermissionSet): string;
    protected runInternal(): Promise<PermissionsResult | undefined>;
    protected buildSheet(permCollectionPropertyName: string, metadataDetails?: Map<string, MetadataDetail> | null): string[][];
    protected processObjectMeta(filePath: string, json: any): void;
    protected processFieldMeta(filePath: string, json: any): void;
    protected processPermissionSetMeta(filePath: string, json: any): void;
}

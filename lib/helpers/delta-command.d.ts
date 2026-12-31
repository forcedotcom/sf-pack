import { CommandBase } from './command-base.js';
import { DeltaOptions } from './delta-options.js';
export type DeltaResult = {
    Copy: number;
    Del: number;
    None: number;
    Ign: number;
};
export declare abstract class DeltaCommandBase extends CommandBase {
    static getFlagsConfig(flagsConfig: any): any;
    static getMissingOptions(deltaOptions: DeltaOptions, deltaFlag: string): string | null;
    static getIgnoredFlags(flags: any, deltaFlag: string): string[];
    static getDeltaOptions(flags: any): Promise<DeltaOptions>;
}

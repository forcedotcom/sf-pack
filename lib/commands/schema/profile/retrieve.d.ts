import { CommandBase } from '../../../helpers/command-base.js';
export type ProfileRetrieveResult = {
    profileDirPath: string;
    profiles: string[];
};
export default class ProfileRetrieve extends CommandBase<ProfileRetrieveResult> {
    static description: string;
    static examples: string[];
    static readonly flags: {
        names: import("@oclif/core/interfaces").OptionFlag<string, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<ProfileRetrieveResult | undefined>;
}

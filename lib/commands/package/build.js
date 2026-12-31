import { CommandBase } from '../../helpers/command-base.js';
export default class Build extends CommandBase {
    static description = CommandBase.messages.getMessage('package.build.commandDescription');
    static state = 'deprecated';
    static hidden = true;
    static examples = [Build.description];
    static flags = {
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
        this.info(Build.description);
        return Promise.resolve({ message: Build.description });
    }
}
//# sourceMappingURL=build.js.map
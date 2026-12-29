import { CommandBase } from '../../helpers/command-base.js';

export default class Build extends CommandBase {
  public static description = CommandBase.messages.getMessage('package.build.commandDescription');

  public static state = 'deprecated';
  public static hidden = true;

  public static examples = [Build.description];

  public static readonly flags = {
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<void> {
    this.info(Build.description);
    return Promise.resolve();
  }
}

import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import Utils from '../../../helpers/utils.js';
import { DeltaCommandBase, DeltaResult } from '../../../helpers/delta-command.js';
import { DeltaProvider, Delta } from '../../../helpers/delta-provider.js';
import { DeltaOptions } from '../../../helpers/delta-options.js';

export type GitResult = DeltaResult;

export default class Git extends CommandBase<GitResult> {
  public static description = CommandBase.messages.getMessage('source.delta.git.commandDescription');

  public static examples = [
    `$ sf source delta git -g git.txt -s force-app -d deploy
    Reads the specified -(g)it diff file 'git.txt' and uses it to identify the deltas in
    -(s)ource 'force-app' and copies them to -(d)estination 'deploy'`,
  ];

  public static gitDeltaProvider = class extends DeltaProvider {
    public name = 'git';
    public deltaLineToken = '\t';
    public deltas = new Map<string, string>();

    public processDeltaLine(deltaLine: string): void {
      const parts: string[] = deltaLine.split(this.deltaLineToken);
      this.deltas.set(Utils.normalizePath(parts[1]), parts[0]);
    }

    public getMessage(name: string): string {
      return CommandBase.messages.getMessage(name);
    }

    public async *diff(source?: string): AsyncGenerator<Delta, any, any> {
      // git has already done all of the hashing/diffing for us
      source = source ? Utils.normalizePath(source) : this.deltaOptions.source;
      for (const [deltaFile, deltaKind] of this.deltas) {
        // Did we exclude the filepath?
        if (!Utils.isUnder(deltaFile, source)) {
          await this.logMessage(`Skipping delta file line: '${deltaFile}' not in source path: '${source}'.`, true);
          continue;
        }
        yield new Delta(deltaKind, deltaFile);
      }
    }
    public async validateDeltaOptions(deltaOptions: DeltaOptions): Promise<string | null> {
      // Currently we don't allow creating the git-diff file
      if (!deltaOptions.deltaFilePath || !(await Utils.pathExists(deltaOptions.deltaFilePath))) {
        return 'No delta -g(it) file specified or specified file does not exist.';
      }
      const results = await super.validateDeltaOptions(deltaOptions);
      return results;
    }
  };

  public static readonly flags = DeltaCommandBase.getFlagsConfig({
    git: Flags.file({
      char: 'g',
      description: CommandBase.messages.getMessage('source.delta.git.gitFlagDescription'),
    }),
  });

  protected name = 'git';
  protected deltas = new Map<string, string>();

  protected async runInternal(): Promise<GitResult | undefined> {
    const { flags } = await this.parse(Git);
    if (flags.options) {
      // A missing options file is created with the defaults and the command stops
      if (!(await this.loadOptionsFile(DeltaOptions, flags.options as string))) {
        return undefined;
      }
      const ignored = DeltaCommandBase.getIgnoredFlags(flags, 'git');
      if (ignored.length) {
        this.warn(`-o was specified: ignoring --${ignored.join(', --')}; the values in the options file are used.`);
      }
    }
    const deltaOptions = await DeltaCommandBase.getDeltaOptions(flags);
    if (!flags.options && flags.git) {
      deltaOptions.deltaFilePath = flags.git;
    }
    const missing = DeltaCommandBase.getMissingOptions(deltaOptions, '-g/--git');
    if (missing) {
      this.raiseError(missing);
    }

    const provider = new Git.gitDeltaProvider();
    provider.debugLog = (message: string): void => this.debug(message);
    provider.isConsoleQuiet = this.jsonEnabled();
    return (await provider.run(deltaOptions)) as GitResult;
  }
}

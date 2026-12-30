import { promises as fs } from 'node:fs';
import md5File from 'md5-file';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import Utils from '../../../helpers/utils.js';
import { DeltaCommandBase, DeltaResult } from '../../../helpers/delta-command.js';
import { DeltaProvider, Delta } from '../../../helpers/delta-provider.js';
import Constants from '../../../helpers/constants.js';
import { DeltaOptions } from '../../../helpers/delta-options.js';

export type Md5Result = DeltaResult;

export default class Md5 extends CommandBase<Md5Result> {
  public static description = CommandBase.messages.getMessage('source.delta.md5.commandDescription');

  public static examples = [
    `$ sf source delta md5 -m md5.txt -s force-app -d deploy
    Reads the specified -(m)d5 file 'md5.txt' and uses it to identify the deltas in
    -(s)ource 'force-app' and copies them to -(d)estination 'deploy'`,
  ];

  public static md5DeltaProvider = class extends DeltaProvider {
    public deltaLineToken = '=';
    public name = 'md5';
    public deltas = new Map<string, any>();

    public processDeltaLine(deltaLine: string): void {
      // Split on the LAST token so file names containing '=' survive
      const index = deltaLine.lastIndexOf(this.deltaLineToken);
      const filePath = Utils.normalizePath(deltaLine.slice(0, index));
      this.deltas.set(filePath, { hash: deltaLine.slice(index + 1).trim(), isFound: false });
    }

    public getMessage(name: string): string {
      return CommandBase.messages.getMessage(name);
    }

    public async *diff(source: string): AsyncGenerator<Delta, any, any> {
      let hasUpdates = false;
      source = source ? Utils.normalizePath(source) : this.deltaOptions.source;

      for await (const deltaFile of Utils.getFiles(source)) {
        if (source && !Utils.isUnder(deltaFile, source)) {
          await this.logMessage(`Skipping delta file line: '${deltaFile}' not in source path: '${source}'.`, true);
          continue;
        }

        const hash = md5File.sync(deltaFile);
        const entry = this.deltas.get(deltaFile);
        let deltaKind: string;
        // Is this the same?
        if (!entry) {
          deltaKind = DeltaProvider.deltaTypeKind.A;
          hasUpdates = true;
          this.deltas.set(deltaFile, { hash, isFound: true });
        } else if (hash !== entry.hash) {
          deltaKind = DeltaProvider.deltaTypeKind.M;
          hasUpdates = true;
          this.deltas.set(deltaFile, { hash, isFound: true });
        } else {
          deltaKind = DeltaProvider.deltaTypeKind.NONE;
          this.deltas.set(deltaFile, { hash, isFound: true });
        }
        // return the delta
        yield new Delta(deltaKind, deltaFile);
      }

      // Check for deletes (entries outside the source are not ours to judge - they are kept as-is)
      const deleted = [];
      for (const [fp, data] of this.deltas) {
        if (!data.isFound && Utils.isUnder(fp, source)) {
          // note deleted files
          deleted.push({ deltaKind: DeltaProvider.deltaTypeKind.D, deltaFile: fp });
          hasUpdates = true;
        }
      }

      // Return deleted entries
      for (const del of deleted) {
        yield del;
        // Remove the delete entry from the deltas
        this.deltas.delete(del.deltaFile);
      }

      // Create the hash file if missing, rewrite it when anything changed (not on a dry run, that would consume the deltas)
      const md5FilePath = this.deltaOptions.deltaFilePath;
      if (!this.deltaOptions.isDryRun && (hasUpdates || !(await Utils.pathExists(md5FilePath)))) {
        if (!md5FilePath) {
          await this.logMessage('No md5 hash file specified - not updating.', true);
          return;
        }
        await this.logMessage('Updating hash file...', true);
        await Utils.mkDirPath(md5FilePath, true);
        let content = '';
        for (const [fp, data] of this.deltas) {
          content += `${fp}${this.deltaLineToken}${data.hash as string}${Constants.EOL}`;
        }
        await fs.writeFile(md5FilePath, content);
        await this.logMessage(`Updated hash file: ${md5FilePath} with ${this.deltas.size} entries.`, true);
      }
    }
  };

  public static readonly flags = DeltaCommandBase.getFlagsConfig({
    md5: Flags.file({
      char: 'm',
      description: CommandBase.messages.getMessage('source.delta.md5.md5FlagDescription'),
    }),
  });

  protected name = 'md5';
  protected deltas = new Map<string, string>();

  protected async runInternal(): Promise<Md5Result | undefined> {
    const { flags } = await this.parse(Md5);
    if (flags.options) {
      // A missing options file is created with the defaults and the command stops
      if (!(await this.loadOptionsFile(DeltaOptions, flags.options as string))) {
        return undefined;
      }
      const ignored = DeltaCommandBase.getIgnoredFlags(flags, 'md5');
      if (ignored.length) {
        this.warn(`-o was specified: ignoring --${ignored.join(', --')}; the values in the options file are used.`);
      }
    }
    const deltaOptions = await DeltaCommandBase.getDeltaOptions(flags);
    if (!flags.options && flags.md5) {
      deltaOptions.deltaFilePath = flags.md5;
    }
    const missing = DeltaCommandBase.getMissingOptions(deltaOptions, '-m/--md5');
    if (missing) {
      this.raiseError(missing);
    }

    const provider = new Md5.md5DeltaProvider();
    provider.debugLog = (message: string): void => this.debug(message);
    provider.isConsoleQuiet = this.jsonEnabled();
    return (await provider.run(deltaOptions)) as Md5Result;
  }
}

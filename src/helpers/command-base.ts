import { Ux, SfCommand, Flags } from '@salesforce/sf-plugins-core';
import { Messages, Org, Connection, SfError } from '@salesforce/core';
import Utils from './utils.js';
import { OptionsBase } from './options.js';
import { OptionsFactory } from './options-factory.js';

// Initialize Messages with the current plugin directory
Messages.importMessagesDirectoryFromMetaUrl(import.meta.url)

export class ConditionalError extends Error {
  public isRethrown = false;

  public constructor(message: string, isRethrown = false) {
    super(message);
    this.isRethrown = isRethrown;
  }
}

// SF Plugins have migrated to ESM
// https://github.com/salesforcecli/cli/wiki/Migrate-Your-Plugin-to-ESM
//
export abstract class CommandBase extends SfCommand<void> {
  // Load the specific messages for this file. Messages from @salesforce/command, @salesforce/core,
  // or any library that is using the messages framework can also be loaded this way.
  public static messages = Messages.loadMessages('@salesforce/sf-pack', 'sf-pack');

  public static targetOrgFlagName = 'target-org';

  protected static commonFlags = {
    [CommandBase.targetOrgFlagName]: Flags.requiredOrg({
      aliases: ['username', 'u'],
    })
  }

  private static uxInst: Ux;

  public org: Org | undefined;

  protected gotError = false;

  protected get orgAlias(): string | undefined {
    this.debug('Start orgAlias');
    return this.org?.getUsername();
  }

  protected get orgId(): string | undefined {
    this.debug('Start orgId');
    return this.org?.getOrgId();
  }

  protected get connection(): Connection | undefined {
    this.debug('Start connection');
    return this.org?.getConnection();
  }

  // The target org for commands that declare the required target-org flag
  protected get requiredOrg(): Org {
    if (!this.org) {
      this.raiseError(`This command requires the ${CommandBase.targetOrgFlagName} flag.`);
    }
    return this.org;
  }

  protected get UX(): Ux {
    if(CommandBase.uxInst == null) {
      CommandBase.uxInst = new Ux({jsonEnabled: this.jsonEnabled()});
    }
    return CommandBase.uxInst;
  }

  public static async readIdsFromFlagOrFile(flagValue: string): Promise<string[]> {
      const ids: string[] = [];
      const trimFunc = (oldIds: string[]): string[] => {
        const newIds  = [];
        for(const id of oldIds ?? []) {
          if(id) {
            newIds.push(id.trim());
          }
        }
        return newIds;
      };
  
      if(await Utils.pathExists(flagValue)) {
        for await (const line of Utils.readFileLines(flagValue)) {
          const results = trimFunc(line.split(','));
          ids.push(...results);
        }
      } else {
        ids.push(...trimFunc(flagValue.split(',')));
      }
      return ids;
    }

  public async run(): Promise<void> {
    this.debug('Start run');

    try {
      this.debug('Start runInternal');
      await this.runInternal();
      this.debug('End runInternal');
    } catch (err) {
      this.errorHandler(err as Error);
    } finally {
      this.log('Done.');
      process.exitCode = this.gotError ? 1 : 0;
    }
  }

  protected errorHandler(err: Error, throwErr = false): void {
    this.debug('Start errorHandler');
    this.gotError = true;
    let message: string;
    let error: Error | ConditionalError | null;
    
    if (err instanceof ConditionalError) {
      this.debug(err.stack);
      message = err.message;
      // Obey the re-thrown 
      error = throwErr && err.isRethrown ? err : null;
    } else if (err instanceof Error) {
      this.debug(err.stack);
      message = err.message;
      error = throwErr ? err : null;
    } else {
      message = `Error: ${JSON.stringify(err)}`;
      error = throwErr ? new Error(message) : null;
    }
    
    // With --json the failure must be reported in the JSON (status 1), not only as a warning
    if (this.jsonEnabled()) {
      const cause = err instanceof Error ? err : undefined;
      const name = cause?.name && cause.name !== 'Error' ? cause.name : 'CommandError';
      throw new SfError(message, name, [], 1, cause);
    }

    this.warn(message);
    if(error) {
      throw error;
    }
  }

  // If the options file doesn't exist yet, the default file is written and null is returned: the command should stop (exit 0).
  // If it exists, the options are loaded from it.
  protected async loadOptionsFile<T extends OptionsBase>(type: new () => T, optionsPath: string): Promise<T | null> {
    const exists = await Utils.pathExists(optionsPath);
    const options = await OptionsFactory.get(type, optionsPath);
    if (!exists) {
      this.UX.log(`Created default options file: ${optionsPath}. Update it and re-run the command.`);
      return null;
    }
    if (!options) {
      this.raiseError(`Unable to read options file: ${optionsPath}.`);
    }
    return options;
  }

  protected raiseError(message: string): never {
    throw new ConditionalError(message, false);
  }

  protected async parse(options?: any, argv?: string[]): Promise<any> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const flags = await super.parse(options,argv);
    this.org = flags.flags[CommandBase.targetOrgFlagName];
    return flags;
  }

  protected abstract runInternal(): Promise<void>;
}

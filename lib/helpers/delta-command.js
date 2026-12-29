import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from './command-base.js';
import { DeltaOptions } from './delta-options.js';
import { OptionsFactory } from './options-factory.js';
import Constants from './constants.js';
export class DeltaCommandBase extends CommandBase {
    static getFlagsConfig(flagsConfig) {
        if (!flagsConfig) {
            flagsConfig = {};
        }
        if (!flagsConfig.options) {
            flagsConfig.options = Flags.file({
                char: 'o',
                description: CommandBase.messages.getMessage('source.delta.optionsFlagDescription')
            });
        }
        if (!flagsConfig.source) {
            flagsConfig.source = Flags.file({
                char: 's',
                description: CommandBase.messages.getMessage('source.delta.sourceFlagDescription')
            });
        }
        if (!flagsConfig.destination) {
            flagsConfig.destination = Flags.file({
                char: 'd',
                description: CommandBase.messages.getMessage('source.delta.destinationFlagDescription')
            });
        }
        if (!flagsConfig.force) {
            flagsConfig.force = Flags.file({
                char: 'f',
                description: CommandBase.messages.getMessage('source.delta.forceFlagDescription')
            });
        }
        if (!flagsConfig.ignore) {
            flagsConfig.ignore = Flags.file({
                char: 'i',
                description: CommandBase.messages.getMessage('source.delta.ignoreFlagDescription')
            });
        }
        if (!flagsConfig.deletereport) {
            flagsConfig.deletereport = Flags.file({
                char: 'r',
                description: CommandBase.messages.getMessage('source.delta.deleteReportFlagDescription')
            });
        }
        if (!flagsConfig.check) {
            flagsConfig.check = Flags.boolean({
                char: 'c',
                description: CommandBase.messages.getMessage('source.delta.checkFlagDescription')
            });
        }
        if (!flagsConfig.copyfulldir) {
            flagsConfig.copyfulldir = Flags.string({
                char: 'a',
                description: CommandBase.messages.getMessage('source.delta.copyFullDirFlagDescription', [Constants.DEFAULT_COPY_DIR_LIST.join()])
            });
        }
        return flagsConfig;
    }
    // The required values can come from the flags or the -o options file, so check them after loading
    static getMissingOptions(deltaOptions, deltaFlag) {
        const missing = [];
        if (!deltaOptions.source) {
            missing.push('-s/--source');
        }
        if (!deltaOptions.destination) {
            missing.push('-d/--destination');
        }
        if (!deltaOptions.deltaFilePath) {
            missing.push(deltaFlag);
        }
        return missing.length ? `Missing required value(s): ${missing.join(', ')}. Specify them as flags or in the -o options file.` : null;
    }
    // The flags that are ignored because the -o options file supplies those values
    static getIgnoredFlags(flags, deltaFlag) {
        if (!flags?.options) {
            return [];
        }
        return ['source', 'destination', 'force', 'ignore', 'deletereport', 'copyfulldir', deltaFlag].filter((name) => flags[name] != null);
    }
    static async getDeltaOptions(flags) {
        let deltaOptions = new DeltaOptions();
        if (!flags) {
            return deltaOptions;
        }
        // When an options file is specified it is the only source of the option values (the flags are ignored)
        if (flags.options) {
            deltaOptions = (await OptionsFactory.get(DeltaOptions, flags.options));
        }
        else {
            deltaOptions.deltaFilePath = flags.deltaFilePath ?? null;
            deltaOptions.source = flags.source ?? null;
            deltaOptions.destination = flags.destination ?? null;
            deltaOptions.forceFile = flags.force ?? null;
            deltaOptions.ignoreFile = flags.ignore ?? null;
            deltaOptions.deleteReportFile = flags.deletereport ?? null;
            if (flags.copyfulldir) {
                deltaOptions.fullCopyDirNames = flags.copyfulldir.split(',');
            }
            else {
                deltaOptions.fullCopyDirNames = [...Constants.DEFAULT_COPY_DIR_LIST];
            }
        }
        // --check is a dry run, even when the other settings come from an options file
        if (flags.check) {
            deltaOptions.isDryRun = true;
        }
        return deltaOptions;
    }
}
//# sourceMappingURL=delta-command.js.map
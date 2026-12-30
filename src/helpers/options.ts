import path from 'node:path';
import { promises as fs } from 'node:fs';
import Utils from './utils.js';
import { SfCore } from './sf-core.js';

export class OptionsSettings {
  public ignoreVersion = false;
}

export abstract class OptionsBase {
  // This field should NOT be serialized see includeField method below
  public version = 1.0;

  private prvSettings: OptionsSettings;

  // Make sure we have a default ctor
  public constructor(init?: Partial<OptionsBase>) {
    Object.assign(this, init);
    this.prvSettings = new OptionsSettings();
  }

  public get isCurrentVersion(): boolean {
    return this.version === this.currentVersion;
  }

  public get settings(): OptionsSettings {
    return this.prvSettings;
  }
  public set settings(optionSettings: OptionsSettings) {
    if (optionSettings) {
      this.prvSettings = optionSettings;
    }
  }

  // eslint-disable-next-line @typescript-eslint/member-ordering
  protected get currentVersion(): number {
    return this.version;
  }

  public async load(optionsPath?: string): Promise<void> {
    const json = await this.readFile(optionsPath);
    if (!json) {
      await this.loadDefaults();
      if (optionsPath) {
        await this.save(optionsPath);
      }
    } else {
      await this.deserialize(json);
      // If we have a filepath AND the version is not current => write the current version
      if (!this.isCurrentVersion && !this.prvSettings.ignoreVersion && optionsPath) {
        this.setCurrentVersion();
        await this.save(optionsPath);
      }
    }
  }

  public async save(optionsPath: string): Promise<void> {
    if (!optionsPath) {
      throw new Error('The optionsPath argument cannot be null.');
    }
    const dir = path.dirname(optionsPath);
    if (dir) {
      await Utils.mkDirPath(dir);
    }
    await fs.writeFile(optionsPath, await this.serialize());
  }

  protected ignoreField(fieldName: string): boolean {
    return fieldName === 'prvSettings';
  }

  protected async deserialize(serializedOptionBase: string): Promise<void> {
    const options = JSON.parse(serializedOptionBase) as Record<string, unknown>;
    const self = this as unknown as Record<string, unknown>;
    for (const field of Object.keys(options)) {
      if (Object.prototype.hasOwnProperty.call(this, field) && !this.ignoreField(field)) {
        self[field] = options[field];
      }
    }
    return Promise.resolve();
  }

  protected async serialize(): Promise<string> {
    // Always check & set the current version before serializing
    if (!this.isCurrentVersion) {
      this.setCurrentVersion();
    }
    const stringify = (key: string, value: unknown): boolean => {
      return (this.ignoreField(key) ? undefined : value) as boolean;
    };
    return Promise.resolve(JSON.stringify(this, stringify, SfCore.jsonSpaces));
  }

  protected async readFile(optionsPath?: string): Promise<string | null> {
    if (!optionsPath) {
      return null;
    }
    if (await Utils.pathExists(optionsPath)) {
      return (await fs.readFile(optionsPath)).toString();
    } else {
      return null;
    }
  }

  // A Map is stored in the options file as an array of [key, value] entries
  protected mapToEntries<K, V>(map: Map<K, V> | undefined): Array<[K, V]> {
    return map ? Array.from(map.entries()) : [];
  }

  protected entriesToMap<K, V>(entries: Iterable<readonly [K, V]> | null | undefined): Map<K, V> {
    return new Map(entries ?? []);
  }

  protected setCurrentVersion(): void {
    this.version = this.currentVersion;
  }

  protected abstract loadDefaults(): Promise<void>;
}

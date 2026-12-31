import { OptionsBase } from '../../src/helpers/options.js';

export class TestOptions extends OptionsBase {
  private static CURRENT_VERSION = 2.0;
  public version = 1.0;

  public get isCurrentVersion(): boolean {
    return TestOptions.CURRENT_VERSION === this.version;
  }

  public loadDefaults(): Promise<void> {
    return Promise.resolve();
  }

  protected setCurrentVersion(): void {
    super.setCurrentVersion();
    this.version = TestOptions.CURRENT_VERSION;
  }
}

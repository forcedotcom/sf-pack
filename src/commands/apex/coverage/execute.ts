import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfTasks } from '../../../helpers/sf-tasks.js';

export type CoverageExecuteResult = {
  jobId: string;
  /** Tests still outstanding: 0 once completed; undefined when not waiting (-w 0) */
  remaining?: number;
};

export default class Execute extends CommandBase<CoverageExecuteResult> {
  public static defaultJobStatusWaitMax = -1;
  public static description = CommandBase.messages.getMessage('apex.coverage.execute.commandDescription');
  public static examples = [
    `$ sf apex coverage execute -u myOrgAlias
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics. The command block until all tests have completed.`,
    `$ sf  apex coverage execute -u myOrgAlias -w 30
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics and waits up to 30 minutes for test completion.`,
    `$ sf apex coverage execute -u myOrgAlias -w 0
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics and returns immediately.`,
  ];

  public static readonly flags = {
    wait: Flags.integer({
      char: 'w',
      description: CommandBase.messages.getMessage('apex.coverage.execute.waitDescription', [
        Execute.defaultJobStatusWaitMax,
      ]),
    }),
    ...CommandBase.commonFlags,
    ...CommandBase.flags,
  };

  protected async runInternal(): Promise<CoverageExecuteResult> {
    const { flags } = await this.parse(Execute);
    this.UX.log('Checking for pending tests...');

    // Wait semantics (-w minutes):
    //   0              check once for running tests (fail if any), queue, and return without waiting for completion
    //   undefined / <0 wait without a time limit (both for running tests and for the new tests)
    //   N > 0          N minutes TOTAL, shared by waiting for running tests and waiting for the new tests
    const startTime = Date.now();
    const totalSeconds = flags.wait > 0 ? flags.wait * 60 : 0;
    // A limit of <= 0 means no limit to waitForApexTests, so a single check uses a 1 second limit
    const preCheckSeconds = flags.wait === 0 ? 1 : totalSeconds;
    await this.waitForApexTests(null, preCheckSeconds);

    // Execute tests (with CodeCoverage)
    let jobId: string | null;
    try {
      jobId = await SfTasks.enqueueApexTests(this.requiredOrg, [], false);
    } catch (err) {
      // The DailyAsyncApexTests limit might have been reached (a 500: jsforce reports no status, only the error code)
      const error = err as { errorCode?: string };
      if (error.errorCode === 'ERROR_HTTP_500') {
        this.raiseError('Unable to queue Apex Test(s) - check DailyAsyncApexTests limit.');
      }
      throw err;
    }
    if (!jobId) {
      this.raiseError('Unable to queue Apex Test(s).');
    }
    this.UX.log('Apex Tests Queued');

    // Are we waiting?
    if (flags.wait === 0) {
      return { jobId };
    }

    // Unlimited (0) unless a total was given, in which case only the time left after the pre-check (at least 1 second)
    const waitCountMaxSeconds =
      totalSeconds > 0 ? Math.max(1, Math.floor(totalSeconds - (Date.now() - startTime) / 1000)) : 0;
    await this.waitForApexTests(jobId, waitCountMaxSeconds, (recordCount) =>
      this.UX.log(`${recordCount} Apex Test(s) remaining.`)
    );
    this.UX.log('Apex Tests Completed');
    return { jobId, remaining: 0 };
  }
}

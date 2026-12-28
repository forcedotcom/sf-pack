import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { SfQuery } from '../../../helpers/sf-query.js';
import { SfTasks } from '../../../helpers/sf-tasks.js';
export default class Execute extends CommandBase {
    static defaultJobStatusWaitMax = -1;
    static description = CommandBase.messages.getMessage('apex.coverage.execute.commandDescription');
    static examples = [
        `$ sf apex coverage execute -u myOrgAlias
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics. The command block until all tests have completed.`,
        `$ sf  apex coverage execute -u myOrgAlias -w 30
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics and waits up to 30 minutes for test completion.`,
        `$ sf apex coverage execute -u myOrgAlias -w 0
    Enqueues Apex Tests to be run in myOrgAlias with Code Coverage metrics and returns immediately.`,
    ];
    static flags = {
        wait: Flags.integer({
            char: 'w',
            description: CommandBase.messages.getMessage('apex.coverage.execute.waitDescription', [
                Execute.defaultJobStatusWaitMax,
            ]),
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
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
        let recordCount = 0;
        for await (recordCount of SfQuery.waitForApexTests(this.requiredOrg, null, preCheckSeconds)) {
            if (recordCount === 0) {
                break;
            }
        }
        if (recordCount !== 0) {
            this.raiseError(`${recordCount} Apex Test(s) are still executing - please try again later.`);
        }
        // Execute tests (with CodeCoverage) ?
        const results = await SfTasks.enqueueApexTests(this.requiredOrg, [], true);
        if (!results) {
            this.raiseError('Unable to queue Apex Test(s).');
        }
        if (results.isError) {
            // The DailyAsyncApexTests limit might have been reached
            if (results.code === 500) {
                this.raiseError('Unable to queue Apex Test(s) - check DailyAsyncApexTests limit.');
            }
            else {
                results.throw();
            }
        }
        this.UX.log('Apex Tests Queued');
        // Are we waiting?
        if (flags.wait === 0) {
            return;
        }
        // Unlimited (0) unless a total was given, in which case only the time left after the pre-check (at least 1 second)
        const waitCountMaxSeconds = totalSeconds > 0 ? Math.max(1, Math.floor(totalSeconds - (Date.now() - startTime) / 1000)) : 0;
        for await (recordCount of SfQuery.waitForApexTests(this.requiredOrg, results.body, waitCountMaxSeconds)) {
            if (recordCount === 0) {
                break;
            }
            this.UX.log(`${recordCount} Apex Test(s) remaining.`);
        }
        if (recordCount !== 0) {
            this.raiseError(`${recordCount} Apex Test(s) are still executing - please try again later.`);
            return;
        }
        this.UX.log('Apex Tests Completed');
    }
}
//# sourceMappingURL=execute.js.map
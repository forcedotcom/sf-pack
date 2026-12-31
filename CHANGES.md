# sf-pack 3.0.0 changes

This guide lists what changed in sf-pack commands between v2.X.X and v3.0.0, command by command.
Version 3.0.0 is a major release with breaking changes, so read the first section before you upgrade.

To see which version you have, run `sf plugins`.

- [Before you upgrade to 3.0: changes that can break scripts](#before-you-upgrade-to-30-changes-that-can-break-scripts)
- [All commands](#all-commands)
- [admin](#sf-admin-user-access) · [apex](#sf-apex-coverage-clear) · [api](#sf-api-eventlog) · [package](#sf-package-build) · [schema](#sf-schema-dictionary) · [source](#sf-source-delta-git-and-sf-source-delta-md5)
- [Known limitations](#known-limitations)

## Before you upgrade to 3.0: changes that can break scripts

| Change | Commands |
|---|---|
| `-o` is no longer short for `--options` / `--output`. It now means `--target-org`, so `-o file.json` fails with an org error. Use the long flag. | apex scaffold, api eventlog, schema dictionary, schema template, source profile, source xpath |
| With `--json`, errors now return the standard sf error JSON (`status: 1`, `name`, `message`). Successful runs now return a `result` object; it used to be empty. | all |
| If the options file doesn't exist, it is created with defaults and the command **stops with exit code 0 without doing any work**. Edit the file and run the command again. | admin user unmask, apex scaffold, api eventlog, schema dictionary, schema template, source xpath, source delta git/md5 (`-o`) |
| The delta commands exit 1 when required values are missing, the `-g` file doesn't exist, or an error occurs (all used to exit 0). `--check` no longer copies anything. With `-o`, the other flags are ignored. | source delta git, source delta md5 |
| Merge errors and a missing `-s` file now fail the command (exit code 0 before). | package merge |
| `-f` / `--userFile` is deprecated; use `--options`. The old flags still work but print a warning. | admin user unmask |
| Files with a text content type are written as the raw bytes. Before, they were saved as a JSON-quoted string. | api get (`Type.Field`), api file get |
| The first output line now has the form `{"code":200,"body":{...}}`. | api query |
| The `-r` path is now made absolute and `{ORG}` in it is replaced. Before, it was used exactly as typed. | apex coverage report |
| `-w 0` no longer waits: it fails at once if tests are running. Before, it waited with no time limit. | apex coverage report |
| `{ORG}` in the `-r` path is now replaced with the org username. | source permissions |
| When a record fails, the command now ends with "Download Failed" (it said "Upload Failed"). | api file get |
| `{ORG}` is replaced everywhere in a `-r` path, not just the first time. | admin user access, apex coverage report, schema dictionary/template/usage |
| Tests now collect code coverage, so runs can take longer. | apex coverage execute |

## All commands

- **`--json` output.**
  - Every command now returns a `result` object; its shape is listed at the end of each command below.
  - When an options file was just created, the result is `{ optionsFileCreated: string }`.
  - Errors return the standard sf error JSON with `status: 1`.
  - Without `--json` nothing changed: errors still show as a warning and exit code 1.
- **Options-file rule.** A missing options file is written with defaults, and the command prints `Created default options file: <path>. Update it and re-run the command.` and exits 0. Before, most commands created the file and then ran with the defaults. An options file that exists but can't be read now fails with `Unable to read options file: <path>.`
- **Names with apostrophes.** Values that go into SOQL (usernames, app labels, class names, object names) are now quoted and escaped, so a name like `O'Brien` no longer breaks the query.
- **Large queries.** A query that hits the 50,000-row limit now returns the rows it got and shows a warning that the results are incomplete. Before, it silently returned no rows.
- **Org API calls go through the standard Salesforce connection.**
  - Errors from the org now show the Salesforce message rather than a raw JSON dump.
  - The `org-api-version` config setting is now respected.
  - The plugin installs fewer dependencies.
- **Incomplete org auth.** If the org's access token or instance URL can't be read, commands that call the API now stop with a clear message. Before, they failed with a 401.
- **Stable file order.** Commands that read files from glob paths now process them in sorted order, so output is the same on every OS (source permissions, source profile, source xpath).
- Node.js 22 or later is required, the same as in v2.

---

## sf admin user access

- Faster on orgs with many apps and permission sets: their access and assignments are fetched in batches, not one query each.
- App labels in `-l` that contain an apostrophe now work.
- Fixed shifted columns in the XLSX report: the Expiration Date value appeared under "Profile Id". Each row now has its Profile Id.
- If writing the report fails, the dumped report data is readable; it used to print `{}`.

`--json` result: `{ reportPath: string, sheets: string[] }`

## sf admin user unmask

- `-f` / `--userFile` is now `--options`, which has no short form. `-f` and `--userFile` still work but print a deprecation warning.
- A missing options file is created and the command exits 0. Before, it was created and the run then failed with "No usernames specified."
- Sandbox keys in the options file can now be the org username or any alias of it.
- More than 200 users can be unmasked in one run.
- Usernames are trimmed and empty entries skipped, so `-l "a@x.com, b@x.com"` works.
- Usernames that aren't found give the warning `Users not found: ...` and exit code 1.
- A failed unmask shows a readable error (it used to show `[object Object]`) and gives exit code 1.

`--json` result: `{ unmasked: string[], failed: { username, error }[], notFound: string[] }`. The exit code is 1 if `failed` or `notFound` has any entries.

## sf admin workspace delete

- Usernames with an apostrophe now work. A failed delete reports the Salesforce error text.
- A failed delete is now a warning with exit code 1; before, it exited 0.

`--json` result: `{ deleted: string[] (workspace Ids), failed: { username, error }[] }`

## sf apex coverage clear

- `-n` class or trigger names that contain an apostrophe now work.
- While waiting for running tests to finish, it checks every 30 seconds. Before, it queried the org nonstop.

Note: Salesforce re-creates an ApexCodeCoverageAggregate record (with a new Id) as soon as it is deleted. Expect aggregates to reappear after a clear.

`--json` result: `{ deleted: { type: string, id: string }[] }`

## sf apex coverage execute

- **Code coverage is now collected.** Before, the tests ran with code coverage turned off, so no new coverage data was recorded. Test runs can take longer.
- `-w` has new meanings:
  - Omitted or `-1`: waits with no time limit, checking every 30 seconds. Before, it gave up with "still executing" after a short burst of checks.
  - `0`: fails at once if tests are already running; otherwise queues the tests and returns without waiting.
  - `N`: N minutes in total, covering both tests that were already running and the new run.

`--json` result: `{ jobId: string, remaining?: number }`. With `-w 0` only `jobId` is returned; after waiting, `remaining` is `0`. A timeout is an error, not a result.

## sf apex coverage report

- `-w 0` checks once for running tests and fails if there are any, the same as `apex coverage execute -w 0`. Otherwise the report is generated without waiting. Before, `0` waited with no time limit, even though the help said "no wait".
- The `-r` path is made absolute and `{ORG}` in it is replaced with the org username. The "written" message shows the full path.
- No longer crashes on coverage rows without coverage data.
- Waiting for running tests checks every 30 seconds. Omitted or `-1` waits with no time limit.

`--json` result: `{ reportPath: string, sheets: string[] }`

## sf apex scaffold

- A missing `--options` file is created and the command exits 0. Before, it ran with the defaults.
- `Time` fields get valid generated code: `Time.newInstance(0, 0, 0, 0)`.
- Faster when the same object is referenced many times.
- Generated phone numbers get a random extension; it used to always be `ext 1`.
- `-o` was removed; use `--options`.
- If one SObject can't be generated, it prints `Unable to generate test setup code for: X.`, carries on with the rest and exits 1. Before, it crashed.

`--json` result: `{ files: string[] }`

## sf api eventlog

- A missing `--options` file is created and the command exits 0. Before, it ran a default query and wrote to `./`.
- Log files are downloaded as raw bytes. Query errors show the Salesforce message.
- An options file without `soqlQuery` fails with "No SOQL query specified."
- `-o` was removed; use `--options`.
- A failed log download no longer stops the run. You get a warning, the remaining files are downloaded, and the command exits 1.
- SOQL containing `+ % & #` works.

`--json` result: `{ files: string[], errors: string[] }`. There is no result when the query finds no records.

## sf api file get

- When a record fails, the command ends with "Download Failed". It used to say "Upload Failed".
- A failed record no longer stops the run. Each failure is listed, the other records are still downloaded, and the command exits 1 at the end. `--allornothing` still stops at the first failure.
- Text files are written as their raw content. Before, they were saved as a JSON-quoted string.
- A missing files path or record Id gives a clear error.
- With the extension column option, "column has no value" (a warning) is now reported separately from "column does not exist" (an error).

`--json` result: `{ ids: string[], files: string[], errors: string[] }`

## sf api file post

- Large-file uploads (over about 37 MB) no longer send the file twice; the JSON part used to carry a base64 copy too. Each file is read once, so uploads are faster.
- Error lines no longer end with a stray `}`.
- Without `-c`, the `Id` and `FileType` CSV columns are dropped before the insert.
- A record Salesforce rejects is now reported as failed and the command ends with "Upload Failed" and exit code 1. Before, it logged `wrote: undefined` and exited 0. `--allornothing` stops at that record.
- Large-file uploads no longer crash when Salesforce returns no result.

`--json` result: `{ ids: string[], files: string[], errors: string[] }` (`files` is always empty for post)

## sf api get

- The `-f` output folder is created if it doesn't exist. Before, the command failed.
- `--tooling` with a `Type.Field` (blob) value now fails with "Blob field access (...) is not supported with the tooling API."
- Blob downloads (`Type.Field`) are written as raw bytes. Text content used to be JSON-quoted.

`--json` result: `{ ids: string[], files: string[] }`

## sf api query

- The first output line is now `{"code":200,"body":{...}}`; it used to include headers and other internal fields. The records line is unchanged.
- Errors show the Salesforce message.
- SOQL is fully URL-encoded, so queries containing `+ % & #` work.

`--json` result: the REST query body, `{ totalSize, done, records, nextRecordsUrl? }`

## sf package build

- Deprecated and hidden from help; running it shows a deprecation warning.

`--json` result: `{ message: string }`

## sf package merge

- The `-s` file must exist; a missing file is now a flag error. Merge errors give exit code 1 and show the actual error. Both used to exit 0.
- Progress and error messages are now shown; before, nothing was printed.

`--json` result: `{ source: string, destination: string, compare: boolean }`

## sf package permissions

- `package-permissions.xml` now includes ApexPage members, which were silently missing.
- When `-m` names several child types of the same parent, all of them are included; before, only the last one was kept.
- A metadata type that can't be listed gives a warning that it may be incomplete.
- Faster: folder contents are listed several folders per call.

`--json` result: `{ packageFile: string, types: string[] }`

## sf schema dictionary

- Options-file rule (see [All commands](#all-commands)). `{ORG}` is replaced everywhere in `-r`.
- Faster: object describes run in parallel and the output order is kept. Entity lookups and validation-rule queries are batched.
- `-o` was removed; use `--options`.
- Fixed a race that could drop the last rows from the XLSX. Temp-file errors now fail the command instead of crashing it.
- Validation rules no longer crash on objects with missing metadata.

`--json` result: `{ reportPath: string, sheets: string[] }`

## sf schema profile retrieve

- The temp folder `Processing_AcuPack_Temp_DoNotUse` is removed when a download fails.
- Fixed a crash on profiles without field permissions.
- Retrieved profiles no longer contain duplicate object and field permission entries.

`--json` result: `{ profileDirPath: string, profiles: string[] }`

## sf schema template

- Options-file rule (see [All commands](#all-commands)). `{ORG}` is replaced everywhere in `-r`.
- Generated phone values get a random extension. Picklists with no values show "No picklist Values for: ..." instead of an error message.
- `-o` was removed; use `--options`.
- `{ORG}` in a `-r` path you supply is replaced; it used to work only in the default path.
- Repeated object names are skipped.
- The command waits until the CSV files are fully written and reports write errors.

`--json` result: `{ reportPaths: string[] }`

## sf schema usage

- Object names with an apostrophe now work. `{ORG}` is replaced everywhere in `-r`.
- Custom objects that aren't found are named in a warning, and the command still runs for the others. If none are found, the error names them.

`--json` result: `{ reportPath: string, sheets: string[] }`

## sf source delta git and sf source delta md5

- **`-c` / `--check` is a real dry run.**
  - It copies nothing, doesn't write the delete report, and doesn't update the md5 hash file.
  - It also works with `-o`.
  - Before, the flag did nothing and files were copied anyway.
- **`-o` options file.** When you pass `-o`, only the values in the file are used. Any of `-s -d -f -i -r -a -g/-m` given alongside it are ignored, with a warning that names them. `--check` still applies.
- **Missing values fail.** If `-s`, `-d` or `-g`/`-m` is missing (from flags or the file), the command fails with `Missing required value(s): ...` and exit code 1. It used to exit 0.
- **Errors give exit code 1.** Errors used to be swallowed: the command logged `{}` and exited 0.
- `--json` output is now valid JSON; it was mixed with console messages before.
- **`-f` force file:**
  - Every forced file that exists is copied, for both git and md5. git used to drop forced files.
  - A forced file that the delta reports as deleted stays deleted.
- **`-i` ignore file:** entries for deleted files now match. Blank lines and surrounding spaces are ignored.
- **Matching:**
  - A path counts as inside `-s` only if it is actually under it; `force-appX/...` no longer matches `-s force-app`.
  - Copying `Foo.cls` no longer also copies `Foo.Bar.cls`.
  - Because of these fixes, copy, ignore and delete counts can differ from v2.
- The `-r` delete report folder is created if needed.
- A `-g` file that doesn't exist fails with `Invalid Command Options: ...` and exit code 1. It used to exit 0 with zero counts.
- `-f`, `-i` and `-r` passed as flags now take effect. They used to work only from an options file.

md5 only:

- Running with a narrower `-s` no longer drops entries outside it from the hash file.
- File names containing `=` load correctly. The hash file is created even when nothing changed (except with `--check`).

`--json` result: `{ Copy: number, Del: number, None: number, Ign: number }`

## sf source permissions

- `{ORG}` in the `-r` path is replaced with the org username.
- A profile and a permission set with the same name each get their own column; before, one overwrote the other.
- The "Unable to find apiName/name" errors now fire when a name really is missing.

`--json` result: `{ reportPath: string, sheets: string[] }`

## sf source profile

- No longer fails with `INVALID_TYPE` when checking Apex page access.
- `-m` / `--modify` and `--output` are deprecated: they never had any effect and now print a warning.
- `-o` was removed from `--output`; `-o` now means `--target-org`.

`--json` result: `{ filesVerified: number, customObjects: number, objectsNotFoundInOrg: string[], hasStandardTabs: boolean }`

## sf source xpath

- A missing options file (default `./xpath-options.json`) is created and the command exits 0 without validating. Before, it was created and the default rules were run.
- `-o` was removed; use `--options`.
- Fixed: the XML text of each file started with a stray `null`.

`--json` result: `{ violations: { file, rule, xPath, value }[] }`. Violations give exit code 1 (unchanged).

---

## Known limitations

- `sf apex coverage clear`: Salesforce re-creates coverage aggregates right after they are deleted. This is platform behavior (see the command above).

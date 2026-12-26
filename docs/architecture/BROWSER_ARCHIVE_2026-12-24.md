# Reversible browser history storage

System / Security owns this migration. Sessions and Exercise Library use its reader.
Medical, Squad and Home retain their existing data owners, visibility checks and sync paths.

## Scope

An active administrator can inspect local storage in Storage health. The short diagnostic
remains bounded. The separate full inspection reads one row at a time and only reports
fixed categories and measurements. Logical JSON sizes and embedded image occurrences
overlap. The browser reports its own estimate of physical usage.

Compaction is local to the browser profile. It does not use a network endpoint, change
pending flags, acknowledge edits, adopt older copies or move media into public storage.
Only ordinary backup envelopes matching the active scope can be converted. Missing
envelope ownership, conflicting principals, manual or restore points, Sessions quota
copies and currently referenced copies remain in their original representation.
Active journals, local working copies, thumbnail caches and offline packages are separate.
No automatic conversion occurs during reads or on launch.

## Invariants

* The original ID in the snapshots store now holds a history-v1 manifest. Immutable
  block-v1 records use IDs containing a scope digest, kind and content digest. Reuse
  requires an exact comparison. Never prune blocks, even after expansion.
* The offline draft and exact image URL substrings are recoverable as the original
  serialized envelope including order, timestamps, all recovery metadata and save context.
  Unrepresentable records stay as they were. The existing whole-copy review predicate
  and Home task projection still apply to decoded history.
* A strict IndexedDB transaction checks the source, latest pointers and persisted block
  bytes against a version already reconstructed in memory. It reads back the replacement
  before committing. A separate transaction reopens the committed version for comparison.
  Each commit is independent. Closing the dialog stops subsequent manual work. Rerunning
  verifies existing conversions and resumes.
* Browsers with older application code cannot read compact history. Keep this reader
  available during any rollback. Use the same administrator, scope, current-access
  callback, single-tab check and per-record lock for recovery. Restore original
  storage format checks the available space and verifies each scoped archive before
  expanding any of them. It restores verified original envelopes to the same IDs.
  Expansion retains all shared blocks.
  It never writes across accounts or transfers a historical draft into a central save.
* On a mismatch keep browser data intact. Reopen the current version with a single
  tab and use the verifier. Central backups do not cover offline-only changes.

## Verifying a change of format

* Automatic saves only inspect the history budget. They retain every distinct
  stored version, including confirmations beyond the former 30-version window.
  Normal save and sync paths do not initiate compaction or explicit pruning.
* In Storage health choose Inspect images and offline history, then Test exact
  recovery. This worker reconstructs eligible originals in memory and reads back
  existing scoped archives. The report distinguishes these counts from pinned,
  unsupported and protected records. Unconverted device backups get a separate
  JSON round trip in memory up to 16 MiB each, reporting only aggregate counts.
  This neither attributes older records to the current account nor increases
  the 8 MiB archive limit. No rehearsal authorizes a later write.
* Limit archive by date uses an exclusive UTC cutoff. Keep the last in-scope
  original at the cutoff, possible passive alternatives and all current pins.
  A complete test binds the ordered selection and eligible original digests
  to this dialog in memory. A separate explicit conversion still checks access,
  current pins, each candidate and exclusive use. Repeat the test after conversion
  with the same cutoff. Compare the local recovery SHA-256 of the ordered JSON
  digest list, including original-format backups. Newer saves are excluded.
* The separate multi-tab action only compacts a tested date range. Oversized
  retained originals alone must still exceed the legacy 100 MiB UTF-16 retention
  budget. Recheck that floor and the aggregate checksum before the first write.
  Hold the origin's read-maintenance lock for this run and the shared history
  write lock for one version at a time. Compare latest references again inside
  each strict transaction. No tab is closed or reloaded. Older clients need
  a refresh before they can review archives. Unbounded conversion and expansion
  still require one tab.
* Compact and verify local history isolates sizeable module values as opaque
  substrings inside the existing history-v1 format. Identical blocks are shared
  only within a scope. Module order and all metadata survive in the envelope.
  The original reader also works for these archives. Unsupported versions retain
  their original format. Check all history counts shared blocks separately.
* A failed readback interrupts the run. The writer can put back its verified
  original only while the unchanged manifest, scope, permission, latest pointers
  and exclusive access still permit it. A competing revision is never replaced.
  If recovery cannot be verified, keep browser data and investigate before retrying.

## Optional automatic archiving

In Profile → Storage health an active administrator can enable or pause automatic
archiving for their current account, team and browser. The default is off. Each
activation starts a new period, leaving all earlier copies untouched. Restoring
the original storage format pauses automation before expansion starts.

The app starts the scheduler after startup. It waits for an idle, visible page
without an open dialog, ongoing editing, playback or pending save. Both the key
timestamp and creation date must be after activation and older than seven days.
The normal ownership, eligibility and current-reference checks still apply.
Unsupported copies remain in original format. No job deletes history or writes
to the server. Closing the browser postpones work until a later session.

Each pass examines at most 16 keys and converts at most four versions. A local
cursor tracks progress. The scheduler retries pending work after a minute and
otherwise checks hourly. The maintenance lock and the per-version history lock
yield to other work. The worker rechecks the latest references in the same
strict transaction as the swap and verifies the committed JSON independently.
On a transaction or readback error automation pauses. Use Test exact recovery
before enabling it again.

Small stores require the service worker to confirm single-tab access for each
swap. Above the legacy retention row limit (3,000) even older rotation code
cannot prune. Conversion can only add rows. The worker rechecks this count
before each swap in a shared browser.

## Automatic storage forecast

Storage health shows the current browser estimate for this site across accounts.
The device's free space and the separate localStorage limit remain unknown.
An unavailable estimate never counts as zero usage. The existing indicators for
pending edits, failed local writes and central sync remain independent.

The signed-in shell checks the estimate after startup, on return and every
five minutes while visible. This runs separately from archiving, including
when the administrator has paused that option. The monitor has no access to
the contents of snapshots and cannot trigger a conversion, cleanup or restore.
It keeps at most one reading per UTC day for 31 days in a separate local
IndexedDB database. Only the timestamp, usage and quota in bytes are recorded.
Opening Storage health reads the series without creating or changing it.

At least three measured days spanning 48 hours and two increases are needed
to project exhaustion. The calculation uses a median of growth rates over at
most eight readings and the current quota. A drop greater than 5% restarts
the trend. A one-time increase alone cannot establish a daily growth rate.

Home and the profile menu show a warning at 80% usage or 30 days remaining,
and a critical warning at 95% or seven days. An updated estimate below both
thresholds clears the warning. If the browser cannot store readings, the
current quota alone can still raise a warning. Review pending work and
backups before freeing device space. Preserve the site's browser data.

## Regression coverage

The browser-archive and browser-archive-migration Playwright suites exercise the normal
admin UI, read-only inspection, exact scoped recovery, duplicate media, a cold restart,
a competing writer, changed pins, denied access, aborts, corruption and expansion.
The automatic archiving tests also cover activation, pause, rollback, contention,
multi-tab operation and advancing the clock. All fixtures use synthetic data.

# Android lessons (verified in real sessions)

## Toolchain
- Reuse a version catalog from a recent local project that builds. Verified combo (Nov 2026): AGP 9.5.2 (built-in
  Kotlin, no `kotlin-android` plugin), Gradle 9.9.1, Kotlin 2.4.21 (compose/serialization/jvm plugins), KSP 2.3.14,
  Compose BOM 2026.11.01, Room 2.8.5 + room plugin with `schemaDirectory`, Navigation 2.10.2 type-safe routes.
- Compose BOM 2026.11 libs require compileSdk 37.1: `compileSdk { version = release(37) { minorApiLevel = 1 } }`.
  The error appears in `checkDebugAarMetadata`; run that task alone to read it.
- `resources.properties` (for `generateLocaleConfig`) must live in `src/main/res/`, not `src/main/`.
- `local.properties`: use forward slashes (`sdk.dir=C\:/Users/...`) — backslashes are escapes.
- Pure domain module: `org.jetbrains.kotlin.jvm` with jvmTarget 17; tests with kotlin-test-junit.
- Release signing from env vars; without them produce an unsigned APK, never fall back to the debug key.
- Lint gotchas: `LocalContext.current.getString` inside composables is an error (use `stringResource`/
  `pluralStringResource`); restricted library-group APIs (e.g. `Shizuku.getServerPatchVersion`) fail lint.

## Emulator / adb
- A user's AVD can be credential-locked: user state `RUNNING_LOCKED`, activities fail with
  "Activity class does not exist" / result -92. Don't wipe it — create a separate AVD by copying only
  `config.ini` (+ a new `.ini` with path) and boot with `-no-snapshot`.
- If a session ends while the emulator runs, its userdata can corrupt: boot never completes and logcat shows
  `system_server` looping with "No fallback file found for /data/system/users/0/settings_secure.xml". Fix: kill it
  and boot the *test* AVD with `-wipe-data` (then reinstall test apps). Prevention: `adb emu kill` before ending.
- Wait for `sys.boot_completed=1`, then `input keyevent KEYCODE_WAKEUP` + `wm dismiss-keyguard`.
- After install, launch with `am start -W -n <appId>/<fully.qualified.Activity>`; check `AndroidRuntime:E` logcat.
- uiautomator dumps are ONE line: count matches with `grep -o … | wc -l`, not `grep -c`; escape regex characters
  (`\(2\)`) when the text to tap is used inside a grep -E pattern; match long texts by prefix, not by fixed length.
- Drive UI via `uiautomator dump` + parse `text="..." bounds=...` and tap the center; pick the Nth match because
  titles and buttons often share text. `input text` can drop characters while the IME loads: type char by char
  and confirm the field value via the dump.
- WorkManager on Android 17 registers jobs in a namespace: find them with
  `dumpsys jobscheduler | grep -i <appId>` (`JOB androidx.work.systemjobscheduler:u0aNNN/ID`). Forcing them
  (`cmd jobscheduler run -f -n androidx.work.systemjobscheduler <appId> <id>`) does NOT run a periodic WorkRequest
  early ("executed before schedule"). A newly enqueued periodic work runs once immediately — so the first run can
  race with UI flows started at the same moment (e.g. a permission dialog). Check `workspec.period_count` in
  `no_backup/androidx.work.workdb` to know whether it already ran. To re-run: disable + re-enable (re-enqueue).
- Inspect app DB: `adb exec-out run-as <appId> cat databases/<db>{,-wal,-shm}` then query locally with sqlite.
- Verify privileged effects independently (`pm list packages -d`, `pm list packages --user 0`).

## PackageManager
- Full inventory needs `QUERY_ALL_PACKAGES` (justify it). `MATCH_UNINSTALLED_PACKAGES` + `FLAG_INSTALLED` reveals
  apps removed for the user. Installer: `getInstallSourceInfo` (API 30+).
- Signers: `apkContentsSigners` = current set (updates must match exactly, all signers for multi-signer apps);
  `signingCertificateHistory` = rotation lineage (identity evidence only). Never treat lineage overlap as "same signer".
- Platform key on emulators/test-key ROMs is the public AOSP test key: a platform signature on a *non-preinstalled*
  app proves nothing. Not every `com.android.*` system package is platform-signed.
- Label loading is the slow part of a scan: cache labels by (lastUpdateTime, versionCode), parallelize with
  `Dispatchers.IO.limitedParallelism(4)`.
- Dynamic receiver for `PACKAGE_ADDED/REPLACED/REMOVED/CHANGED` with `RECEIVER_NOT_EXPORTED` keeps inventory fresh
  only while the process lives. For changes made while the app was not running use
  `getChangedPackages(seq)` on every foreground; the counter resets at boot (`Settings.Global.BOOT_COUNT`) → full scan.

## Networking & update metadata
- OkHttp: `followSslRedirects(false)` (no https→http), generic User-Agent, gzip is negotiated and decompressed
  transparently (digests apply to the decompressed bytes). Cleartext is blocked by default for targetSdk ≥ 28.
- Stream big JSON with Gson's `JsonReader` (pure JVM → testable in the domain module); keep only needed fields.
- `java.util.jar.JarFile(file, true)` verifies v1 JAR signatures on Android too: read the entry fully, then check
  `entry.codeSigners` leaf cert SHA-256 against a pinned value; reject unexpected non-META-INF entries.
- F-Droid specifics (index-v2 format, official key, mirrors, CDN desync, fau.de not serving APKs): see the project's
  `docs/RESEARCH.md` in HyperUpdate when building anything F-Droid related.

## Room
- Write migrations from the exported schema: build once (`kspDebugKotlin`), copy `createSql` from
  `schemas/<db>/<version>.json`, never hand-write DDL. Verify by installing the new build over old data on a device.

## Shizuku (API 13.1.5, manager 13.6.0)
- Provider: `rikka.shizuku.ShizukuProvider`, authority `${applicationId}.shizuku`,
  permission `android.permission.INTERACT_ACROSS_USERS_FULL`.
- Use `UserService` (AIDL, `destroy()` = 16777114), not `newProcess`. Set `.tag()` (stable under R8),
  `.daemon(false)`, `.version(VERSION_CODE)`; bind on Main; await with timeout; catch `RuntimeException` (bind wraps
  RemoteException). Keep rule: `-keep class <UserService> { public <init>(); }` + the AIDL interface.
- Listeners: binder received (sticky), binder dead, permission result. Revocation inside Shizuku has no callback →
  refresh state on app foreground (ProcessLifecycleOwner).
- Start on emulator via adb: `adb shell <dir of pm path>/lib/x86_64/libshizuku.so` (start.sh no longer created).
- Android 17: `pm uninstall [-k] --user N <system app>` as shell → "only root can delete system app for a particular
  user". `pm disable-user`, `pm enable`, `cmd package install-existing` still work as shell. Gate per-user removal
  on root for API ≥ 37 and show the reason.

## Compose / UI
- `NavigationSuiteScaffold(layoutType, navigationSuiteItems = { item(...) })` with
  `NavigationSuiteScaffoldDefaults.calculateFromAdaptiveInfo(currentWindowAdaptiveInfo())`; hide the bar on detail
  screens on phones (`NavigationSuiteType.None`).
- ViewModels via `viewModel(key, factory = viewModelFactory { initializer { … } })` from a CompositionLocal container.
- Snackbar messages as resource id + args in state; consume after showing. Format args must match the string (pass
  `orEmpty()` instead of omitting an arg).
- Spanish plurals need `one`, `many`, `other`. Avoid "%d words" strings (use plurals or "Label: %d").
- Guard privileged buttons against double taps with an atomic check-and-set in the ViewModel, re-evaluated per CAS retry.
- versionName often carries git build metadata (`13.6.0.r1086.2650830c`) while release tags are `v13.6.0`: strip only
  unambiguous suffixes (`.rNNN.<hex>`, `-N-g<hex>`) before comparing, keep everything else ambiguous.
- Release artifacts (APK + .sha256 + notes) go in the scratchpad, never in an un-ignored repo folder; compare the
  GitHub asset `digest` after `gh release create`.
- Glass/translucent UI: a transparent Scaffold/Surface colour breaks contentColorFor() (text turns black) — pass
  contentColor explicitly and provide LocalContentColor at the shell. Real blur (backdrop lib) only on the navigation
  layer + one hero per screen; frosted translucent cards elsewhere. Blur needs API 31, RuntimeShader refraction 33.
- `cmd package uninstall-system-updates <pkg>` exits 1 even when it prints "Success" (Android 17); without a package
  it reverts EVERY system app. Compressed system apps (stub + .apk.gz) stay UPDATED_SYSTEM_APP afterwards: verify by
  the code path changing, not by the flag. Never trust exit codes alone — check PackageManager state.
- Compose: a connector/divider with fillMaxHeight inside a Row needs Row(Modifier.height(IntrinsicSize.Min)); inside a
  LazyColumn it silently looks fine, in a normal Column it fills the screen. A Compose UI test caught it.
- `connectedDebugAndroidTest` uninstalls the app under test (its data is gone): run it only on a test AVD.
- adb UI scripts: never use `set --` inside a function that still needs its own $1 (it overwrote the typed text).
- OkHttp follows redirects to any https host: for allow-listed downloads use followRedirects(false) and check
  every hop against a per-source host list (GitHub assets -> release-assets.githubusercontent.com).
- A release can ship several apps (KeePassDX -free/-libre): pick the asset whose name matches the package's
  words, and still verify package+signer after download (that check caught the wrong pick on device).
- Background refresh that writes from a stale row copy resurrects links the user removed: write inside a
  transaction only if the row still has the same locator/origin.
- A horizontal LazyRow given screenPadding() (which includes the floating nav bar height) leaves a big gap.
- Ed25519 (signify/minisign) on minSdk < 33: BouncyCastle Ed25519Signer; blobs are base64("Ed" + 8-byte key id +
  32-byte key | 64-byte sig). Check the key id before verifying; test against the real published files.
- Some vendors serve files only through third-party mirrors (VideoLAN): treat mirror .sha256 as untrusted, rely
  on the signing-key check after download, and say so in the security docs.
- A reinstalled debug app loses Shizuku permission and REQUEST_INSTALL_PACKAGES (appops set ... allow on the AVD).
- Baseline Profiles on AGP 9.5 / Gradle 9.9: androidx.baselineprofile 1.5.0 (com.android.test module +
  targetProjectPath, app: baselineProfile(project(...)) + profileinstaller). Generator taps must re-find nodes
  (StaleObjectException on recomposing tabs). Measured gain on emulator: ~8% cold start, less variance.
- Automated a11y audit without Espresso: dump each screen with uiautomator, flag clickable/checkable nodes without
  text/content-desc in their subtree and targets < 48dp (density from `wm density`). Caught unnamed Switches.
- Package-name-only suggestions must exclude apps whose vendor is proven by signature (microG reuses Google names).
- generateReleaseBaselineProfile uninstalls/reinstalls the target app (its data is lost): run it on the test AVD only.

## Physical-device sessions (verified on Xiaomi HyperOS 4, Android 17)
- First run on a real phone finds what the emulator cannot: real inventories expose same-package-name apps from
  other repos (other signer), version names that go *down* while version codes go up, long localized labels that
  break Row layouts, and capitalised relative times mid-sentence. Budget a device review pass before calling UI done.
- Never touch the user's packages; update only your own app in place (same release key keeps data). Measure with
  `am start -W`, `dumpsys gfxinfo <pkg> reset` + scripted swipes, `dumpsys netstats detail` per uid.
- `am start` right after `force-stop`/install can be swallowed on HyperOS: use `am start -W` and check
  `dumpsys activity activities | grep topResumedActivity` before driving the UI.
- Untrusted text formatters (release notes, Markdown): no regex with overlapping quantifiers
  (`(.*?)\s*#*\s*$` is catastrophic); parse headings with string ops, cap input/line length, run off the main
  thread, and add a timed hostile-input test. An independent reviewer agent caught this.
- Room: when adding migration N→N+1, bump the migration test's LATEST constant too — otherwise every test still
  validates against N.json, the new migration never runs and the suite passes green (caught by a reviewer agent).
- Overlays (RRO) are ~25 % of packages on OEM ROMs: detect with public `ApplicationInfo.isResourceOverlay()` (API 31+),
  not names, `FLAG_HAS_CODE` (unreliable) or `cmd overlay list` (incomplete). Keep them findable (Disabled filter, search).
- Compose UI tests on real screens: after `performScrollToNode` the target can sit under a floating nav bar, so
  `performClick` hits the bar; call `performSemanticsAction(SemanticsActions.OnClick)` on the clickable node instead.
  Items inside a scrolling dialog need `performScrollTo()` before `assertIsDisplayed()`.
- `connectedDebugAndroidTest` fails with INSTALL_FAILED_VERSION_DOWNGRADE if a higher-versionCode build of the app was
  left on the device (e.g. by an E2E update test): uninstall it first. AGP 9 ignores `-Pandroid.injected.version.code`.
- strings.xml: an unescaped `'` gives a misleading aapt error ("Invalid unicode escape sequence"); use `’` or `\'`.
- Split bundles (.apks): build a test config split with `aapt2 link --manifest` (`split="config.es"`, same package and
  versionCode, `hasCode=false`) + zipalign + apksigner with the same key; one PackageInstaller session, one
  `openWrite` per part. `dumpsys package <pkg>` → `splits=[base, config.es]` proves it.
- Offline-first uploads: a server "quota full" must use a status the client treats as retryable (e.g. 507), never
  one it already maps to "permanently rejected" (413/400) — a rejected row drops out of the "unsynced" count and a
  logout/wipe then deletes the only copy. Columns the server measures (size, mime) must not be overwritable by sync.
- Sync ack: force-apply server copies only for rows that were in the sent batch and are unchanged since; copies of
  rows not sent (server-side recalculations) go through normal last-write-wins.
- Compose state that must survive rotation/process death and points at an entity: save its id (String) with
  rememberSaveable/SavedStateHandle and resolve it from the live state, not the entity object with remember.
- `LocalDate.ofInstant` is API 34+: use `instant.atZone(zone).toLocalDate()` (lint NewApi catches it). Width-based
  layout switches: `LocalWindowInfo.current.containerSize`, not `Configuration.screenWidthDp` (lint error).
- Landscape on API 37 emulators: `adb shell wm user-rotation lock 1` (settings user_rotation alone is ignored).
- Compose BOM 2026.12.00 (Compose 1.13.x, Material 3 1.5): needs compileSdk 37.2 — AGP 9 DSL
  `compileSdk { version = release(37) { minorApiLevel = 2 } }` (AGP downloads the platform). M3 1.5 breaks:
  `ExposedDropdownMenu` becomes a top-level extension (add `import androidx.compose.material3.ExposedDropdownMenu`);
  `rememberModalBottomSheetState(skipPartiallyExpanded=true)` → `rememberBottomSheetState(SheetValue.Hidden,
  setOf(Hidden, Expanded))`; `VisualTransformation` text fields deprecated (→ SecureTextField/TextFieldState).
  No sources jar for M3 1.5: read signatures with `javap` on classes.jar (grep class files first; javap per class is slow).
- Liquid Glass on Compose: `io.github.kyant0:backdrop` (layerBackdrop on content + drawBackdrop with
  vibrancy/blur/lens + onDrawSurface tint). Blur needs API 31, lens API 33: raise tint opacity below those.
  Content must pass under the bar (no bottom padding on the host) and lists reserve the bar height themselves.
- Git Bash mangles `/sdcard/...` and `/opt/...` args (adb shell, ssh): set `MSYS_NO_PATHCONV=1` or quote the whole
  remote command.
- Play Billing 9.2: `Purchase.products` is deprecated (fails allWarningsAsErrors) → `productsList.any { it.productId == ID }`.
- Liquid Glass reusable pattern (verified GuardaTicket 1.22): a `LocalGlassBackdrop` CompositionLocal provided ONLY around
  overlays (never around the recorded content, or it samples itself); shared buttons turn glass when it is non-null.
  Secondary screens: Scaffold content goes under a transparent topBar if the top padding is applied inside verticalScroll;
  title moves into a glass capsule when scrolled + a status-bar fade scrim. Over photos use a dark low-alpha tint + white icons.

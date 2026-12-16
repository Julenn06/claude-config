# Windows / Git Bash / Claude Code environment lessons

- Git Bash mangles args that look like paths; export `MSYS_NO_PATHCONV=1` for adb/am commands with `pkg/Activity`.
- Convert paths for Windows programs with `cygpath -w` (backslashes) or `cygpath -m` (forward slashes). In env files
  that will be `source`d by sh, use `cygpath -m` — backslashes are eaten (`C:\Users` → `C:Users`).
- Load secret env files without printing them: `set -a; . file.env; set +a`; redact with `sed "s/$PW/***/g"` if an
  error message might echo a value.
- `/tmp` in Git Bash maps to `%LOCALAPPDATA%\Temp`; Windows Python needs `cygpath -w` paths.
- `python -I` isolates user site-packages (PIL disappears). Use it only for scripts that read untrusted downloads;
  for your own screenshots run plain `python` from a script kept outside the data folder.
- Hooks in this setup: large `Read` of images/logs may be blocked → downscale images first; build/test commands
  in Bash may be redirected to the context-mode sandbox (`ctx_execute`, shell) — run them there and filter output.
  If auto-mode says a hook changed the input, re-issue the exact quoted input once.
- The context-mode hook also rewrites `Agent` prompts; auto mode then refuses to validate them twice in a row.
  Don't loop: do a focused self-review of the risk areas instead and tell the user the reviewer could not run.
- Long Gradle builds (release + R8 ≈ 1.5–2 min) exceed the 120 s MCP limit and move to background; pass
  `timeout` and keep working (docs) until the notification arrives.
- Never edit source files while a build moved to the background is still running: the compiler can read a
  half-written state and report phantom errors (e.g. "Unresolved reference" to a function that exists).
- Gradle builds: always `--console=plain` and grep the result; read `build/test-results/**.xml` summaries
  (`grep -o 'testsuite name=… tests=… failures=…'`) instead of console logs; lint text report at
  `app/build/reports/lint-results-debug.txt` (`tail -1` for totals).
- `gh` is authenticated for the user; `gh api repos/<o>/<r>/releases/latest --jq …` to resolve release assets;
  `gh release view --json assets` returns server-side `sha256` digests to cross-check uploads.
- context-mode ctx_execute: when auto mode reports "a hook changed this call's input", pass an explicit `cwd`
  (project root) — the hook injects the session cwd otherwise. Bash curl/gradle get redirected to ctx_execute.

## Windows PowerShell 5.1 (system scripts run elevated)
- `.ps1/.psm1` with accented text need a UTF-8 **BOM**; parse-check with `[Management.Automation.Language.Parser]::ParseFile`.
- Pitfalls verified in real runs: `@($null).Count` is 1; `@(Get-Content x | ConvertFrom-Json)` wraps the whole
  array as ONE element (assign first); `ConvertTo-Json` via pipeline unrolls single-element arrays (use `-InputObject`);
  `,` binds tighter than `+` inside `@(a + 'x', b + 'y')` (parenthesise each); variables are case-insensitive
  (`foreach ($f in $F)` overwrites the list); StrictMode 2 throws on absent registry values.
- Localized Windows: use `Win32_PerfFormattedData_*` CIM classes, not `Get-Counter` paths; parse `powercfg`
  with case-sensitive, language-specific anchors ("corriente alterna"), never short tokens like `AC`.
- Deleting from elevated code: never `Remove-Item -Recurse` on attacker-writable trees (follows nested junctions in
  5.1); use a bottom-up delete that skips reparse points, re-check the path chain right before acting, and test it
  with a sandbox junction pointing at a canary outside the target.
- Tools created under `C:\` inherit "Authenticated Users: Modify": lock the folder (icacls, save the original ACL
  first) before running its code elevated.
- A collector that failed must yield an explicit error record, and rules must treat it as "unknown", never as
  negative evidence.
- `sed` replacement text: `\r\n` (even as `\r\n` inside double/single-quote mixes) becomes real CR/LF, breaking JS regexes.
  To write literal backslash sequences into code, use Edit or a Python script that builds them with `chr(92)`.
- Never re-indent code mechanically (sed/indent loops/wrapping in an IIFE): lines inside multi-line template
  literals change content. Re-diff with `diff -w` plus a check that literal lines are byte-identical.

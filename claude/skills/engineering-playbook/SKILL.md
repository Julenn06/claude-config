---
name: engineering-playbook
description: The user's standard way of building software with Claude — autonomous, security-first, evidence-based, token-efficient. Use for ANY non-trivial software work: creating a project, implementing features, fixing bugs, reviewing, refactoring, building, releasing (Android, web, backend, CLI…). Covers reconnaissance, reuse of verified toolchains, architecture, security invariants, honesty about certainty, verification on the real target, independent review, documentation/state files, commits and releases. Load it at the start of the task, before writing code.
---

# Engineering playbook

How to turn a request into working, verified, secure software with the fewest wasted tokens.
Every rule here was applied and validated in real sessions. Platform-specific lessons live in
`references/` — read only the file that matches the task:
- `references/android.md` — Android/Kotlin/Compose/Gradle/emulator/Shizuku/signing.
- `references/windows-env.md` — Git Bash on Windows, hooks, tool quirks, screenshots.

## 1. Non-negotiables
1. **Do the work, don't describe it.** Plans are short and immediately followed by code, builds and tests.
2. **Never fabricate**: APIs, versions, test results, capabilities, availability, user approval. If unknown → check it
   (source code, registry metadata, a quick experiment) or say it is unknown.
3. **Never overstate certainty.** Use explicit confidence levels (verified / strong / candidate / unverified / none).
   Heuristics (names, prefixes, strings) never produce "verified". Unknown risk ⇒ fail closed.
4. **No fake functionality.** No placeholder success states, no mock data in production paths. If a feature is not
   implemented, the UI/output says so plainly.
5. **Preserve the user's work and environment.** Inspect before overwriting; never wipe their data, devices, AVDs,
   configs or branches. Create separate resources for testing instead.
6. **Report precisely**: implemented / tested / verified (how) / not verified / blocked. Numbers over adjectives.

## 2. Workflow
**Phase 0 — Recon (cheap, targeted, one or two batched commands).**
Directory state, git status, toolchains present (SDK, JDK, runtimes), caches with versions, connected devices.
Look for the user's *other projects* on disk: a recent project that already builds is the best source of a verified
toolchain/version catalog — copy that combination instead of guessing versions. Check skills/agents that exist
(`find-skills` for gaps; install nothing untrusted; read only the parts of a skill you will apply).

**Phase 1 — Research only what is risky.** Verify sensitive APIs against primary sources (library source code,
official README, Maven/registry metadata). Record conclusions once in `docs/RESEARCH.md`; never re-research them.

**Phase 2 — Domain first.** Put business rules (comparisons, classification, policies, matching, validation) in a
pure module with no platform dependency and unit-test it before UI. Run tests immediately.

**Phase 3 — Build incrementally, compile early.** Write the skeleton + first screen, build, fix, then expand.
When a build fails: read the exact error, fix the root cause, rebuild the smallest target.

**Phase 4 — Verify on the real target.** Install and drive the real app (emulator/device/browser): real data,
real permissions, real privileged operations, state checked with an independent tool (e.g. `pm list`, DB query).
Measure (startup, scan time) before claiming performance. Exercise the release/optimized build too.

**Phase 5 — Independent review.** After meaningful implementation, launch a read-only reviewer agent with a
focused brief (priority areas, file list, "report file:line, severity, failure scenario, fix; ≤40 lines").
Fix every valid finding, add a regression test per logic bug, re-verify on target. State what was not fixed and why.

**Phase 6 — Persist state.** Keep compact project docs (see §8) and commit at milestones.

## 3. Token & context economy
- Batch independent tool calls in one message; chain related shell steps in one command.
- Filter output at the source: `grep -E "^e: |error|FAILED|BUILD"`, `tail`, `head`, `cut -c1-200`. Never dump full
  build logs, dependency trees, whole files or full XML/JSON.
- Read files only to edit them; read only the needed line range. Use search tools to locate code.
- Query data with code (sqlite/python/jq) and print only the answer.
- Write long generated content (strings, translations, docs) once, directly to files; use extraction scripts to
  list what is needed (e.g. grep all `R.string.*` ids used before writing resources).
- Mechanical edits across files: one sed/perl/python script instead of many Edit calls — but use Edit for
  delicate multi-line logic.
- Screenshots: downscale (≈40%) to JPEG before viewing; inspect UI text via accessibility dumps instead of images
  when only text/bounds are needed.
- Delegate only bounded, independent work to agents; never duplicate an agent's work while it runs.
- Don't re-explain completed work; final reports are structured and short.

## 4. Security rules
- Validate all external input with allow-lists (grammar regex + length), not deny-lists.
- Privileged/elevated code exposes **typed operations only** — never "run arbitrary command". Fixed argv, no shell,
  timeouts, bounded output, exception-safe threads (an uncaught exception can kill a privileged process).
- Defence in depth: the privileged side re-checks critical rules even if the caller already did.
- Decide on **fresh state** right before acting (no stale cache → TOCTOU). Verify the result through an independent
  source of truth, not command output.
- Once a privileged/destructive operation starts, its verification and audit record must complete (non-cancellable).
- Destructive actions: protection policy → clear explanation → explicit confirmation → action → verification → log.
  Batch actions evaluate every item; one failure never aborts the rest; protected items are skipped and reported.
- Fail closed when evidence is missing (unknown signer, missing reference data ⇒ block).
- Security protections are invariants in code, not user settings. Document them in `docs/SECURITY.md`.
- Secrets: never in repo, logs, output or commits. Generate signing keys/passwords with a CSPRNG, store them outside
  the repo with restrictive permissions, load via environment, redact in any printed output. Tell the user where they
  are and that they must back them up.
- Privacy: local-first, no telemetry, exclude private data from backups; diagnostic/shared reports are sanitized
  (no lists of user data, identifiers, raw command output).
- Least privilege: declare permissions only with the feature that needs them; justify sensitive ones.
- Downloads are untrusted: isolated directory, verify signature/hash before use, never execute them.
- Remote metadata: pin the publisher key, verify signature → declared digest/size (while streaming, capped) → only
  then parse. Refuse rollbacks (older than last accepted) and freezes (older than the publisher's max age).
  Treat CDNs/mirrors as untrusted transport: they go out of sync and serve HTML error pages with 200/404 instead
  of files — verify, then fall back to the next mirror. Validate every field later used in a URL or path.
- "Already done" markers (notified, processed, acknowledged) are written only after the action really happened;
  a run that could not act (no permission, offline) must leave the marker untouched.
- Sources that publish no key/version (GitHub Releases): never infer the link; let the user link it, show the
  result as unconfirmed and offer "download to verify" — the artifact itself (signer + version vs installed) is
  the proof. Every download gets an absolute size ceiling even when the source declares none.
- Third-party mirrors with signed/expiring download links or ads: use them for discovery only (opt-in, honest
  "unconfirmed"), never automate their downloads; let the user bring the file and verify it locally against what is
  installed. Gate vendor-specific sources by device family: the same identifiers mean different things elsewhere.
- Incremental sync (diffs/patches): verify against a full rebuild with an idempotency test on real data — rewind
  only the watermark over a current store, apply the newest real patch, require a byte-identical result.
- Pinning third-party keys: compute the fingerprint from the live signed artifact AND find it verbatim on the
  operator's official page; if it can't be confirmed, leave that source out. Freshness limits (maxAge) only where
  the publisher declares them — release-driven repos are legitimately old; rollback checks always.
- When a scraped source "doesn't work well", re-read the full listing page before trusting a search endpoint:
  search often returns one item (e.g. newest of any region) while the page has the per-variant history.
- Large public datasets: download the whole public file and match locally rather than sending the user's data
  (e.g. their app list) to a server.

## 5. Architecture & code
- Simple, explicit, layered: UI → ViewModel/state → use cases/repositories → system/data. UI never calls system
  or privileged APIs directly. Manual DI is fine for small graphs.
- Modules only where the boundary pays off (e.g. pure domain module for fast tests).
- Immutable UI state from combined flows; heavy work off the main thread; bounded parallelism for I/O fan-out;
  one mutex for operations that must not interleave (full refresh vs single-item refresh); atomic DB transactions
  for data that must be consistent together.
- Persistence: schema export on, real migrations (never destructive fallback) — test by installing over old data.
- Comments explain *why* (constraints, verified platform behavior), not what.
- No dead code, no unused settings, no TODO placeholders.

## 6. UI/UX
- Design system first (palette with tonal roles, semantic status colors, type scale, shapes, components).
- One or two hero moments per screen; badges only for states needing attention; quiet metadata lines otherwise.
- Every list/screen has loading, empty, error and "not available yet" states.
- Accessibility: 48dp targets, labels kept, content descriptions, contrast ≥4.5:1, reduced-motion support.
- Adaptive navigation (bar on phones, rail on large screens). All user text in resource files, translated to the
  user's language as well as English.
- Look at real screenshots and fix what looks noisy or duplicated.

## 7. Testing
- Unit-test domain rules exhaustively, including the cases that would *overstate certainty* or mislead
  (downgrades shown as updates, ambiguous inputs, missing evidence, transitivity of comparators).
- Every review/bug finding in logic gets a regression test.
- Lint must have 0 errors; remaining warnings are justified.
- Smoke-test the optimized/release build on the target (obfuscation can break reflection-loaded classes).
- Browser extensions: Puppeteer 26 (`launch({ browser, enableExtensions: true })` + `browser.installExtension(dir)`)
  loads an unpacked MV3 extension in both Chrome for Testing and Firefox (verified Chrome 158 / Firefox 161).
  npm 12 blocks dependency postinstall scripts: download test browsers explicitly
  (`npx puppeteer browsers install chrome firefox`), and set `PUPPETEER_SKIP_DOWNLOAD` in CI.
- Every e2e check needs a negative control: break the feature on purpose once and confirm the check fails.

## 8. Project memory (create in every substantial project)
- `CLAUDE.md` — purpose, commands, stack versions, conventions, where things are. Compact.
- `docs/PROJECT_STATE.md` — phase, verified items (with how), limitations, decisions, next 3 priorities.
  Update at the end of each session so work can resume without the conversation.
- `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/RESEARCH.md` (verified facts + sources), `docs/ROADMAP.md`, `README.md`.

## 9. Git & releases
- Meaningful commits at milestones; never commit secrets, local SDK paths or build outputs.
- New repositories default to **private** unless the user says otherwise (publishing is irreversible).
- Release = optimized build signed with a dedicated key → verify signature (print cert SHA-256) → install and
  smoke-test → publish as pre-release while alpha, with honest notes (works / not included / limitations /
  tested-on) plus the cert SHA-256 and a `.sha256` file; confirm the platform's asset digest matches.

## 10. Final report template
What changed · key decisions · skills/agents actually used · tests & checks run with results · what was verified
on the real target (and how) · what is not verified · risks/next steps. Language: the user's language.

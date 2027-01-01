# ai-qa-agents-demo

[![PR checks](https://github.com/abhidoteth/ai-qa-agents-demo/actions/workflows/pr-checks.yml/badge.svg)](https://github.com/abhidoteth/ai-qa-agents-demo/actions/workflows/pr-checks.yml)
[![Nightly](https://github.com/abhidoteth/ai-qa-agents-demo/actions/workflows/nightly.yml/badge.svg)](https://github.com/abhidoteth/ai-qa-agents-demo/actions/workflows/nightly.yml)

Playwright API tests for role-based permissions (RBAC) on a small demo API, with pull-request checks that run only the tests a change affects.

**What it shows**

- Tests built from a role x action permission matrix: 4 roles x 9 actions. 50 API tests, 35 of them generated from the matrix
- Negative cases (400, 401, 403, 404, 409), and checks of the effect, not only the status code
- 2 planted bugs (`BUGGY=1`). The nightly CI run turns red if the tests stop catching either of them.
- CI that maps changed files to test tags, so a pull request runs only the tests it needs
- Three small AI agent prompts (`.claude/agents/`) that draft tests, run targeted checks and draft bug reports. Their instructions leave the final decision to a person.

**Stack:** JavaScript, Node 20+, Playwright Test (API only, no browser), Express, GitHub Actions

## Quick start

```bash
npm ci
npm test                    # Playwright starts the app on port 3100 by itself
npx playwright show-report  # HTML report with the steps of each test
```

Sample output (shortened):

```text
  ✓  28 tests/permission-matrix.spec.js › Member cannot delete another member's doc (403) @docs
  ✓  49 tests/sharing.spec.js › removing a guest really takes their access away @sharing
  ...
  50 passed (6.8s)
```

With `BUGGY=1`, exactly the 5 tests listed under "Planted bugs" fail and the other 45 pass.

## Folder map

```text
app/                 tiny Express API with in-memory data (auth, docs, sharing, members)
tests/               Playwright API tests + fixtures.js (loginAs, newDoc, newMember, cleanup)
scripts/             affected-tags.js: changed files -> test tags
                     check-planted-bugs.js: do the tests still catch both planted bugs?
.github/workflows/   pr-checks.yml (affected tests per PR), nightly.yml (full suite + planted-bug check)
.claude/agents/      qa-tester, pr-checker, bug-writer prompts
```

All data is fake: no real users, no credentials, no outside services.

## Why I chose this

- **API tests, not UI tests.** Permission rules are enforced by the API, and API tests are fast and stable.
- **A role x action matrix as the spec.** A missing role or action is easy to spot in a table, and one new row adds four tests.
- **Check the effect, not only the status code.** Planted bug 2 answers 204 "done" but the guest keeps access. Only a follow-up read catches it.
- **Run only the affected tests on a pull request.** Feedback comes while the change is still fresh. When the script is unsure, it runs everything.
- **AI agents only draft.** They raise false alarms and can write assertions that match the bug. So their instructions say: take expected values from the matrix, and let a person confirm a failure before a bug is filed.

## Architecture

```text
  changed files (git diff)                   ticket / failed test
           |                                          |
           v                                          v
  scripts/affected-tags.js                   .claude/agents/
  file -> area tags, e.g. "@docs|@sharing"   qa-tester | pr-checker | bug-writer
           |                                          |
           +--------------------+---------------------+
                                |  npx playwright test --grep "<tags>"
                                v
  tests/*.spec.js        Playwright Test, API only, no browser
                         fixtures.js: loginAs, newDoc, newMember, cleanup
                                |  HTTP + "Authorization: Bearer <token>"
                                v
  app/                   Express API, in-memory data
                         routes: auth | docs | sharing | members
                         BUGGY=1 turns on 2 planted bugs
                                |
                                v
  playwright-report/     HTML report  -->  for a person to check before a bug is filed

  CI   .github/workflows/pr-checks.yml   every PR: only the affected tests, report uploaded
       .github/workflows/nightly.yml     every night: full suite, plus the planted-bug check
```

## More ways to run it

Check that the tests still catch both planted bugs (see "Planted bugs" below):

```bash
npm run test:planted
```

Or switch the bugs on and look at the 5 failing tests yourself:

```bash
BUGGY=1 npm test                                  # macOS, Linux, Git Bash
$env:BUGGY='1'; npm test; Remove-Item Env:BUGGY   # Windows PowerShell
```

Only the tests a change needs:

```bash
node scripts/affected-tags.js app/routes/members.js   # prints @members
npm run test:affected -- app/routes/members.js        # runs those 11 tests
```

To try the API by hand: `npm start` (port 3000), then `POST /api/login` with `{"email": "member@example.com"}`, and send the token you get back as `Authorization: Bearer <token>`. Seeded users: `owner@`, `admin@`, `member@`, `member2@` and `guest@example.com`.

## Permission matrix

| Action | Owner | Admin | Member | Guest |
|---|---|---|---|---|
| See a doc that was not shared with them | yes | yes | yes | no (404) |
| Create a doc | yes | yes | yes | no (403) |
| Edit another member's doc | yes | yes | yes | no (403) |
| Delete their own doc | yes | yes | yes | - |
| Delete another member's doc | yes | yes | no (403) | no (403) |
| Share a doc with a guest | yes | yes | yes | no (403) |
| Remove a guest's access | yes | yes | yes | no (403) |
| Add a workspace member | yes | yes | no (403) | no (403) |
| Remove a workspace member | yes | yes | no (403) | no (403) |

Also: guests can read the docs that were shared with them. Nobody can remove the Owner, not even the Owner (403). A doc a guest can't see answers exactly like a doc that doesn't exist (404 when they open, edit or delete it), so guests can't probe which docs exist. A missing or unknown token gets 401.

`tests/permission-matrix.spec.js` has the same 9 rows as data and makes one test per role per row. Every cell of the table is tested: 9 rows x 4 roles, minus the one empty cell (guests can't create docs, so they never have one of their own) = 35 tests. A new row adds four more.

Each of these tests checks two things: the status code, and whether the action really happened (read back from the API afterwards). So "403, but the doc is deleted anyway" fails, and so does "201, but never saved".

## Tests

| Spec | Tag | Tests | What it covers |
|---|---|---|---|
| permission-matrix.spec.js | @docs, @sharing, @members | 35 | every cell of the permission matrix: the status code and the effect |
| auth.spec.js | @auth | 4 | login for every role, email in capitals or with spaces, bad login (400, 401), missing or bad token (401) |
| docs.spec.js | @docs | 3 | create-read-edit-delete flow, bad input (400), unknown id (404) |
| sharing.spec.js | @sharing | 5 | guest read-only access, hidden docs answer like missing ones, removing access, who can share |
| members.spec.js | @members | 3 | a removed member loses access at once, nobody can remove the Owner, bad input (400, 409) |

Each test creates the docs and members it needs and deletes them afterwards, even when it fails (the `cleanup` fixture in `tests/fixtures.js`). The five seeded users are shared, and no test changes them. That's why the tests can run in parallel and in any order.

## Planted bugs (BUGGY=1)

| # | Bug | Where | Caught by |
|---|---|---|---|
| 1 | A Member can delete another member's doc | `app/routes/docs.js` | "Member cannot delete another member's doc (403)" |
| 2 | Removing a guest's access answers 204, but the guest can still open the doc | `app/routes/sharing.js` | "removing a guest really takes their access away", and in the matrix "Owner / Admin / Member can remove a guest's access (204)" |

Bug 2 is the kind a status-code-only test misses: the API says "done", so the test has to check the effect too.

`npm run test:planted` runs the suite with `BUGGY=1` and passes only if exactly the tests in this table fail and all the others pass. If a planted bug slips through, another test breaks or the app doesn't start, it exits with code 1. The nightly workflow runs the same command, so the nightly run turns red.

## Targeted runs

`scripts/affected-tags.js` maps changed files to test tags (the `AREA_TAGS` table at the top of the script). When it's unsure, it runs everything: a few extra tests cost less than a missed regression.

```text
$ node scripts/affected-tags.js app/routes/docs.js
@docs|@sharing
affected-tags: affected areas: @docs, @sharing
$ node scripts/affected-tags.js app/store.js
.*
affected-tags: app/store.js is shared or not mapped to an area
```

The docs routes also decide what guests can see, so the sharing tests run too. Every area uses the store, so that means the full suite (`.*`).

With no file arguments (as in CI) it reads `git diff --name-only origin/main...HEAD` itself. It prints only the pattern on stdout and the reason on stderr, so the pattern is easy to capture.

## How the AI agents fit in

1. **The matrix is the spec.** It says what each role may do. The prompts tell the agents to take expected values from there, never from what the app returns today.
2. **Agents draft and run** (`.claude/agents/`):
   - `qa-tester` turns one ticket's expected results into a spec, runs it and returns Pass/Fail with evidence.
   - `pr-checker` maps a PR's changed files to tags and runs only those tests.
   - `bug-writer` turns a confirmed failure into a draft bug report: steps, expected, actual, evidence.
3. **A person decides.** The prompts treat a FAIL as a suspected bug until a person has checked it, and every bug report as a draft. The question to ask about a drafted test: do the expected values come from the spec, or from whatever the app does today?

To use them, open this folder in Claude Code and ask, for example, "Use the pr-checker agent on this branch."

I'm Abhi Mishra, a QA automation engineer open to remote roles. More of my work: [abhii.pages.dev](https://abhii.pages.dev)

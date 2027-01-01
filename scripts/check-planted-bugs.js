#!/usr/bin/env node
// Do the tests still catch both planted bugs (README "Planted bugs")?
//
//   npm run test:planted                  runs the whole suite with BUGGY=1
//   npm run test:planted -- --workers=2   options after "--" go to Playwright
//
// Exit code 0 only if exactly the tests in MUST_FAIL failed and every other test passed.
// Anything else is exit code 1: a bug that slipped through, another test that broke,
// or an app that never started.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MUST_FAIL = [
  // Bug 1: a Member can delete another member's doc.
  "Member cannot delete another member's doc (403)",
  // Bug 2: removing a guest's access answers 204, but the guest can still open the doc.
  // Three roles may remove a guest, so the matrix catches it three times.
  "Owner can remove a guest's access (204)",
  "Admin can remove a guest's access (204)",
  "Member can remove a guest's access (204)",
  'removing a guest really takes their access away',
];

const ROOT = path.join(__dirname, '..');
const RESULTS = path.join(ROOT, 'test-results', 'results.json'); // written by the json reporter in playwright.config.js

fs.rmSync(RESULTS, { force: true }); // an old file must never be read as the result of this run

console.log(`Running every test with BUGGY=1. ${MUST_FAIL.length} tests must fail below: that is the point.\n`);
const playwright = require.resolve('@playwright/test/cli');
spawnSync(process.execPath, [playwright, 'test', ...process.argv.slice(2)], {
  cwd: ROOT,
  env: { ...process.env, BUGGY: '1' },
  stdio: 'inherit',
});

const report = fs.existsSync(RESULTS)
  ? JSON.parse(fs.readFileSync(RESULTS, 'utf8'))
  : { suites: [], errors: [{ message: 'Playwright wrote no results' }] };

// In the report, tests sit inside nested suites (file > describe > test). This makes one flat list.
function testsIn(suite) {
  const here = (suite.specs || []).map((spec) => ({
    title: spec.title,
    status: spec.tests[0].results[0]?.status ?? 'did not run', // one result per test, because retries is 0
  }));
  return [...here, ...(suite.suites || []).flatMap(testsIn)];
}
const tests = report.suites.flatMap(testsIn);

const problems = report.errors.map((error) => error.message); // errors outside a test, e.g. the app did not start
for (const title of MUST_FAIL) {
  if (!tests.some((test) => test.title === title)) problems.push(`"${title}": did not run`);
}
for (const { title, status } of tests) {
  const expected = MUST_FAIL.includes(title) ? 'failed' : 'passed';
  if (status !== expected) problems.push(`"${title}": should be ${expected}, but is ${status}`);
}

if (problems.length > 0) {
  console.error(`\nPlanted-bug check FAILED:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
const others = tests.length - MUST_FAIL.length;
console.log(`\nPlanted-bug check passed: ${MUST_FAIL.length} tests failed as they should, the other ${others} passed.`);

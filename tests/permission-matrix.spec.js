// The role x action permission matrix, data-driven: each row becomes one test per role.
// This table is the spec. It matches the matrix in README.md, so change both together.
//
// Every row returns two things: the API's answer (`res`), and whether the action really happened
// (`happened`), which is read back from the API afterwards. A status code is only what the API says,
// so "403, but deleted anyway" has to fail here, and so does "201, but never saved".
const crypto = require('node:crypto');
const { test, expect, uniqueEmail } = require('./fixtures');

// Can this user open the doc? Only 200 and 404 are answers to that. A 500 must not count as a "no".
async function canOpen(client, doc) {
  const res = await client.get(`/api/docs/${doc.id}`);
  expect([200, 404], `open ${doc.id}`).toContain(res.status());
  return res.status() === 200;
}

// The user with this email, or undefined. Logging in is the only way to ask the API who is a member.
async function findUser(request, email) {
  const res = await request.post('/api/login', { data: { email } });
  expect([200, 401], `log in as ${email}`).toContain(res.status());
  return res.status() === 200 ? (await res.json()).user : undefined;
}

const MATRIX = [
  {
    action: 'create a doc',
    tag: '@docs',
    expected: { Owner: 201, Admin: 201, Member: 201, Guest: 403 },
    async run({ api, owner, cleanup }) {
      const title = `Matrix doc ${crypto.randomUUID()}`;
      const res = await api.post('/api/docs', { data: { title } });
      // Look for the title in the Owner's list: that also finds (and cleans up) a doc created in spite of a 403.
      const list = await (await owner.get('/api/docs')).json();
      const created = list.find((doc) => doc.title === title);
      if (created) cleanup.doc(created.id);
      return { res, happened: created !== undefined };
    },
  },
  {
    action: "delete another member's doc",
    tag: '@docs',
    expected: { Owner: 204, Admin: 204, Member: 403, Guest: 403 },
    async run({ api, owner, newDoc }) {
      // Shared with the Guest so every role can see it. Then 403 means "not allowed", not "not found".
      const doc = await newDoc('OtherMember', { shareWithGuest: true });
      const res = await api.delete(`/api/docs/${doc.id}`);
      return { res, happened: !(await canOpen(owner, doc)) };
    },
  },
  {
    action: 'add a workspace member',
    tag: '@members',
    expected: { Owner: 201, Admin: 201, Member: 403, Guest: 403 },
    async run({ api, request, cleanup }) {
      const email = uniqueEmail();
      const res = await api.post('/api/members', { data: { email, role: 'Member' } });
      const added = await findUser(request, email);
      if (added) cleanup.member(added.id);
      return { res, happened: added !== undefined };
    },
  },
];

for (const row of MATRIX) {
  for (const [role, status] of Object.entries(row.expected)) {
    const allowed = status < 400;
    const name = `${role} ${allowed ? 'can' : 'cannot'} ${row.action} (${status})`;
    test(name, { tag: row.tag }, async ({ loginAs, request, cleanup, newDoc }) => {
      const api = await loginAs(role);
      const owner = await loginAs('Owner'); // sees every doc, so the Owner checks what really happened
      const { res, happened } = await row.run({ api, owner, request, cleanup, newDoc });

      // Soft checks: if the status is wrong, we still want to see what happened to the data.
      expect.soft(res.status(), `${role} tries to ${row.action}`).toBe(status);
      expect.soft(happened, `did it really happen? (${row.action})`).toBe(allowed);
    });
  }
}

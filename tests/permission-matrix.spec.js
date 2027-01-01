// The role x action permission matrix, data-driven: each row becomes one test per role.
// This table is the spec. It has the same rows as the matrix in README.md, so change both together.
//
// Every row returns two things: the API's answer (`res`), and whether the action really happened
// (`happened`), which is read back from the API afterwards. A status code is only what the API says,
// so "403, but deleted anyway" has to fail here, and so does "201, but never saved".
const crypto = require('node:crypto');
const { test, expect, USERS, uniqueEmail } = require('./fixtures');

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
    action: 'see a doc that was not shared with them',
    tag: '@docs',
    expected: { Owner: 200, Admin: 200, Member: 200, Guest: 404 },
    async run({ api, newDoc }) {
      const doc = await newDoc('OtherMember');
      const res = await api.get(`/api/docs/${doc.id}`);
      // The list is the second way to see a doc, and it must agree with the first one.
      const list = await (await api.get('/api/docs')).json();
      return { res, happened: list.some(({ id }) => id === doc.id) };
    },
  },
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
    action: "edit another member's doc",
    tag: '@docs',
    expected: { Owner: 200, Admin: 200, Member: 200, Guest: 403 },
    async run({ api, owner, newDoc }) {
      // Shared with the Guest so every role can see it. Then 403 means "not allowed", not "not found".
      const doc = await newDoc('OtherMember', { shareWithGuest: true });
      const res = await api.patch(`/api/docs/${doc.id}`, { data: { title: 'Edited' } });
      const { title } = await (await owner.get(`/api/docs/${doc.id}`)).json();
      expect([doc.title, 'Edited'], 'the title is the old one or the new one').toContain(title);
      return { res, happened: title === 'Edited' };
    },
  },
  {
    action: 'delete their own doc',
    tag: '@docs',
    // No Guest: guests can't create docs, so they never have one of their own.
    expected: { Owner: 204, Admin: 204, Member: 204 },
    async run({ role, api, owner, newDoc }) {
      const doc = await newDoc(role);
      const res = await api.delete(`/api/docs/${doc.id}`);
      return { res, happened: !(await canOpen(owner, doc)) };
    },
  },
  {
    action: "delete another member's doc",
    tag: '@docs',
    expected: { Owner: 204, Admin: 204, Member: 403, Guest: 403 },
    async run({ api, owner, newDoc }) {
      const doc = await newDoc('OtherMember', { shareWithGuest: true }); // shared for the same reason as above
      const res = await api.delete(`/api/docs/${doc.id}`);
      return { res, happened: !(await canOpen(owner, doc)) };
    },
  },
  {
    action: 'share a doc with a guest',
    tag: '@sharing',
    expected: { Owner: 200, Admin: 200, Member: 200, Guest: 403 },
    async run({ api, guest, newDoc }) {
      const doc = await newDoc('OtherMember');
      const res = await api.post(`/api/docs/${doc.id}/share`, { data: { userId: USERS.Guest.id } });
      return { res, happened: await canOpen(guest, doc) };
    },
  },
  {
    action: "remove a guest's access",
    tag: '@sharing',
    expected: { Owner: 204, Admin: 204, Member: 204, Guest: 403 },
    async run({ api, guest, newDoc }) {
      const doc = await newDoc('OtherMember', { shareWithGuest: true });
      const res = await api.delete(`/api/docs/${doc.id}/share/${USERS.Guest.id}`);
      return { res, happened: !(await canOpen(guest, doc)) };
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
  {
    action: 'remove a workspace member',
    tag: '@members',
    expected: { Owner: 204, Admin: 204, Member: 403, Guest: 403 },
    async run({ api, request, newMember }) {
      const member = await newMember();
      const res = await api.delete(`/api/members/${member.id}`);
      return { res, happened: (await findUser(request, member.email)) === undefined };
    },
  },
];

for (const row of MATRIX) {
  for (const [role, status] of Object.entries(row.expected)) {
    const allowed = status < 400;
    const name = `${role} ${allowed ? 'can' : 'cannot'} ${row.action} (${status})`;
    test(name, { tag: row.tag }, async ({ loginAs, request, cleanup, newDoc, newMember }) => {
      const api = await loginAs(role); // the role under test does the action
      // These two look at the result: the Owner sees every doc, the Guest only what was shared with them.
      const owner = await loginAs('Owner');
      const guest = await loginAs('Guest');
      const { res, happened } = await row.run({ role, api, owner, guest, request, cleanup, newDoc, newMember });

      // Soft checks: if the status is wrong, we still want to see what happened to the data.
      expect.soft(res.status(), `${role} tries to ${row.action}`).toBe(status);
      expect.soft(happened, `did it really happen? (${row.action})`).toBe(allowed);
    });
  }
}

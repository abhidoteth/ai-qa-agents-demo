const { test, expect, USERS, uniqueEmail } = require('./fixtures');

test.describe('workspace members', { tag: '@members' }, () => {
  test('Admin can remove a member, and their token stops working', async ({ loginAs, cleanup }) => {
    const admin = await loginAs('Admin');
    const email = uniqueEmail();

    const added = await admin.post('/api/members', { data: { email, role: 'Member' } });
    expect(added.status()).toBe(201);
    const member = await added.json();
    cleanup.member(member.id);

    const newcomer = await loginAs(email);
    expect((await newcomer.get('/api/docs')).status()).toBe(200);

    expect((await admin.delete(`/api/members/${member.id}`)).status()).toBe(204);
    // Removing someone must also end the session they already have, not just block new logins.
    expect((await newcomer.get('/api/docs')).status()).toBe(401);
  });

  test('nobody can remove the Owner, not even the Owner', async ({ loginAs }) => {
    // If this ever fails, the Owner really is gone and later tests fail too: fix this one first.
    for (const role of ['Owner', 'Admin', 'Member', 'Guest']) {
      const client = await loginAs(role);
      const res = await client.delete(`/api/members/${USERS.Owner.id}`);
      expect.soft(res.status(), `${role} tries to remove the Owner`).toBe(403);
    }
    const owner = await loginAs('Owner');
    expect((await owner.get('/api/docs')).status(), 'the Owner is still there').toBe(200);
  });

  test('adding a member rejects bad input (400) and duplicates (409)', async ({ loginAs, cleanup }) => {
    const admin = await loginAs('Admin');
    const taken = USERS.Member.email;
    // reason: the error must name the real problem, so a 400 for some other cause doesn't count.
    const cases = [
      { name: 'missing email', data: { role: 'Member' }, status: 400, reason: /email/ },
      { name: 'unknown role', data: { email: uniqueEmail(), role: 'Superuser' }, status: 400, reason: /role/ },
      { name: 'a second Owner', data: { email: uniqueEmail(), role: 'Owner' }, status: 400, reason: /role/ },
      { name: 'email in use', data: { email: taken, role: 'Member' }, status: 409, reason: /in use/ },
      { name: 'same in capitals', data: { email: taken.toUpperCase(), role: 'Member' }, status: 409, reason: /in use/ },
    ];
    for (const { name, data, status, reason } of cases) {
      await test.step(name, async () => {
        const res = await admin.post('/api/members', { data });
        const body = await res.json();
        if (res.status() === 201) cleanup.member(body.id); // accepted by mistake: don't leave them behind
        // Soft checks note a failure and go on, so one bad case doesn't hide the others.
        expect.soft(res.status()).toBe(status);
        expect.soft(body.error).toMatch(reason);
      });
    }
  });
});

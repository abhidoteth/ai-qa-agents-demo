const { test, expect, USERS } = require('./fixtures');

test.describe('docs', { tag: '@docs' }, () => {
  test('Member can create, read, edit and delete their own doc', async ({ loginAs, cleanup }) => {
    const member = await loginAs('Member');

    const doc = await test.step('create', async () => {
      const res = await member.post('/api/docs', { data: { title: 'Release checklist', content: 'v1' } });
      expect(res.status()).toBe(201);
      const created = await res.json();
      cleanup.doc(created.id); // registered right away, so a failing later step still cleans up
      expect(created).toMatchObject({ title: 'Release checklist', content: 'v1', ownerId: USERS.Member.id });
      return created;
    });

    await test.step('read', async () => {
      const res = await member.get(`/api/docs/${doc.id}`);
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ id: doc.id, title: 'Release checklist' });
    });

    await test.step('edit', async () => {
      const res = await member.patch(`/api/docs/${doc.id}`, { data: { content: 'v2' } });
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ title: 'Release checklist', content: 'v2' });
    });

    await test.step('delete', async () => {
      expect((await member.delete(`/api/docs/${doc.id}`)).status()).toBe(204);
      // Check the effect, not just the status code: the doc must really be gone.
      expect((await member.get(`/api/docs/${doc.id}`)).status()).toBe(404);
    });
  });

  test('bad input returns 400 with a reason', async ({ loginAs, newDoc, cleanup }) => {
    const member = await loginAs('Member');
    const doc = await newDoc('Member');
    const create = (data) => member.post('/api/docs', { data });
    const edit = (data) => member.patch(`/api/docs/${doc.id}`, { data });
    // A Buffer is sent exactly as it is. Playwright would turn a plain string into valid JSON first.
    const sendBrokenJson = () =>
      member.post('/api/docs', { headers: { 'Content-Type': 'application/json' }, data: Buffer.from('{"title": ') });

    // reason: the error must name the real problem, so a 400 for some other cause doesn't count.
    const cases = [
      { name: 'create without a title', send: () => create({ content: 'no title' }), reason: /title/ },
      { name: 'create with a blank title', send: () => create({ title: '   ' }), reason: /title/ },
      { name: 'create with numeric content', send: () => create({ title: 'Notes', content: 42 }), reason: /content/ },
      { name: 'edit to a blank title', send: () => edit({ title: '' }), reason: /title/ },
      { name: 'malformed JSON', send: sendBrokenJson, reason: /end of JSON/ },
    ];
    for (const { name, send, reason } of cases) {
      await test.step(name, async () => {
        const res = await send();
        const body = await res.json();
        if (res.status() === 201) cleanup.doc(body.id); // accepted by mistake: don't leave the doc behind
        // Soft checks note a failure and go on, so one bad case doesn't hide the others.
        expect.soft(res.status()).toBe(400);
        expect.soft(body.error).toMatch(reason);
      });
    }
  });

  test('an unknown doc id returns 404', async ({ loginAs }) => {
    // As the Owner, who can see every doc, so 404 here can only mean "does not exist".
    const owner = await loginAs('Owner');
    const path = '/api/docs/no-such-doc';
    expect.soft((await owner.get(path)).status(), 'read').toBe(404);
    expect.soft((await owner.patch(path, { data: { title: 'New title' } })).status(), 'edit').toBe(404);
    expect.soft((await owner.delete(path)).status(), 'delete').toBe(404);
  });
});

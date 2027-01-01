// The users every app start begins with: one per role, plus a second Member so "someone else's doc" can be tested.
// Fake example.com addresses. The demo logs in by email only, so there are no credentials to leak.
// The tests read this file too (tests/fixtures.js), so every id and email is written down only once.
module.exports = {
  Owner: { id: 'u1', email: 'owner@example.com', role: 'Owner' },
  Admin: { id: 'u2', email: 'admin@example.com', role: 'Admin' },
  Member: { id: 'u3', email: 'member@example.com', role: 'Member' },
  OtherMember: { id: 'u4', email: 'member2@example.com', role: 'Member' },
  Guest: { id: 'u5', email: 'guest@example.com', role: 'Guest' },
};

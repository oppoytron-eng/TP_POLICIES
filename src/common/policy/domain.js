'use strict';

const DOMAIN = {
  name: 'chat',
  predicates: [
    ['request', 4, 'edb'],
    ['account', 1, 'edb'],
    ['group', 1, 'edb'],
    ['member', 2, 'edb'],
    ['role', 3, 'edb'],
    ['invited', 2, 'edb'],
    ['banned', 2, 'edb'],
    ['muted', 2, 'edb'],
    ['blocked', 2, 'edb'],
    ['same', 2, 'idb'],
    ['staff', 2, 'idb'],
    ['outranks', 3, 'idb'],
    ['allow', 4, 'query'],
    ['deliver', 1, 'query'],
  ],
  atoms: [
    '-', 'owner', 'admin', 'member',
    'cgroupe', 'join', 'leave', 'members', 'msgs', 'states',
    'gbroadcast', 'invite', 'kick', 'ban', 'unban',
    'promote', 'demote', 'mute', 'unmute',
    'dm', 'block', 'unblock',
  ],
};

function factsFor(groupName, groupsMap, usersSet = new Set(['alice', 'bob', 'carol']), blocksMap = new Map()) {
  const facts = [];
  for (const u of usersSet) facts.push({ predicate: 'account', terms: [u] });
  for (const [blocker, blockedSet] of blocksMap.entries()) {
    for (const target of blockedSet) {
      facts.push({ predicate: 'blocked', terms: [blocker, target] });
    }
  }

  const g = groupsMap.get(groupName);
  if (!g) return facts;

  facts.push({ predicate: 'group', terms: [groupName] });
  for (const u of g.members) facts.push({ predicate: 'member', terms: [groupName, u] });
  for (const [u, r] of g.roles.entries()) facts.push({ predicate: 'role', terms: [groupName, u, r] });
  for (const u of g.invited) facts.push({ predicate: 'invited', terms: [groupName, u] });
  for (const u of g.banned) facts.push({ predicate: 'banned', terms: [groupName, u] });
  for (const u of g.muted) facts.push({ predicate: 'muted', terms: [groupName, u] });
  return facts;
}

module.exports = { DOMAIN, factsFor };

'use strict';
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { Policy } = require('../common/policy/policy');
const { DOMAIN, factsFor } = require('../common/policy/domain');

const HOST = '127.0.0.1';
const PORT = 7011;
const PARTICIPANTS = new Set(['alice', 'bob', 'carol']);
const SIMPLE_ACTIONS = new Set(['cgroupe', 'join', 'leave', 'members', 'msgs', 'states']);
const TARGET_ACTIONS = new Set(['invite', 'kick', 'ban', 'unban', 'promote', 'demote', 'mute', 'unmute']);

const SOURCE = fs.readFileSync(path.join(__dirname, '../common/policy/chat.dl'), 'utf8');
const groups = new Map();
const clients = new Map();

function createGroup(name, owner) {
  return {
    name,
    members: new Set([owner]),
    roles: new Map([[owner, 'owner']]),
    invited: new Set(),
    banned: new Set(),
    muted: new Set(),
    messages: [],
    states: [],
  };
}

function recordState(g, action, actor, dest = '-') {
  g.states.push({ ts: Date.now(), action, actor, dest });
}

const atelier = createGroup('atelier', 'alice');
atelier.members.add('bob');
atelier.roles.set('bob', 'member');
groups.set('atelier', atelier);

function send(socket, payload) {
  if (socket && !socket.destroyed) socket.write(JSON.stringify(payload) + '\n');
}

function dispatcher(policy, socket, input) {
  if (!input || typeof input !== 'object') return send(socket, { status: 'invalid-request' });
  const { user, action, group } = input;
  const dest = input.dest || input.target || '-';

  if (!PARTICIPANTS.has(user) || typeof action !== 'string' || typeof group !== 'string' || !group) {
    return send(socket, { status: 'invalid-request' });
  }
  if (action === 'gbroadcast' && (typeof input.msg !== 'string' || !input.msg.trim())) {
    return send(socket, { status: 'invalid-request' });
  }
  if (TARGET_ACTIONS.has(action) && !PARTICIPANTS.has(dest)) {
    return send(socket, { status: 'invalid-request' });
  }
  if (!SIMPLE_ACTIONS.has(action) && !TARGET_ACTIONS.has(action) && action !== 'gbroadcast') {
    return send(socket, { status: 'invalid-request' });
  }

  clients.set(user, socket);
  const request = { user, action, group, dest: TARGET_ACTIONS.has(action) ? dest : '-' };
  const verdict = policy.decide(request, factsFor(group, groups));

  if (!verdict.allowed) {
    return send(socket, { status: 'denied', code: 'not-allowed', obstacles: verdict.obstacles });
  }

  if (action === 'cgroupe') {
    const g = createGroup(group, user);
    recordState(g, 'cgroupe', user);
    groups.set(group, g);
    return send(socket, { status: 'ok', action, group });
  }

  const g = groups.get(group);

  if (action === 'join') {
    g.invited.delete(user);
    g.members.add(user);
    g.roles.set(user, 'member');
  } else if (action === 'leave') {
    g.members.delete(user);
    g.roles.delete(user);
    g.muted.delete(user);
  } else if (action === 'members') {
    return send(socket, { status: 'ok', members: Object.fromEntries(g.roles) });
  } else if (action === 'msgs') {
    return send(socket, { status: 'ok', msgs: g.messages });
  } else if (action === 'states') {
    return send(socket, { status: 'ok', states: g.states });
  } else if (action === 'gbroadcast') {
    const entry = { ts: Date.now(), from: user, msg: input.msg, recipients: verdict.recipients };
    g.messages.push(entry);
    for (const r of verdict.recipients) send(clients.get(r), { status: 'message', group, from: user, msg: input.msg });
    return send(socket, { status: 'delivered', count: verdict.recipients.length });
  } else if (action === 'invite') {
    g.invited.add(dest);
  } else if (action === 'kick') {
    g.members.delete(dest);
    g.roles.delete(dest);
    g.muted.delete(dest);
  } else if (action === 'ban') {
    g.members.delete(dest);
    g.roles.delete(dest);
    g.invited.delete(dest);
    g.muted.delete(dest);
    g.banned.add(dest);
  } else if (action === 'unban') {
    g.banned.delete(dest);
  } else if (action === 'promote') {
    g.roles.set(dest, 'admin');
  } else if (action === 'demote') {
    g.roles.set(dest, 'member');
  } else if (action === 'mute') {
    g.muted.add(dest);
  } else if (action === 'unmute') {
    g.muted.delete(dest);
  }

  recordState(g, action, user, TARGET_ACTIONS.has(action) ? dest : '-');
  return send(socket, { status: 'ok', action, group, ...(TARGET_ACTIONS.has(action) && { dest }) });
}

(async () => {
  const policy = await Policy.load(DOMAIN, SOURCE);
  net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try { dispatcher(policy, socket, JSON.parse(line)); }
        catch { send(socket, { status: 'invalid-request' }); }
      }
    });
  }).listen(PORT, HOST, () => console.log(`Serveur en écoute sur ${HOST}:${PORT}`));
})();

'use strict';
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { Policy } = require('../common/policy/policy');
const { DOMAIN, factsFor } = require('../common/policy/domain');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT ?? 7011);
const PARTICIPANTS = new Set(['alice', 'bob', 'carol']);
const SIMPLE_ACTIONS = new Set(['cgroupe', 'join', 'leave', 'members', 'msgs', 'states']);
const GROUP_TARGET_ACTIONS = new Set(['invite', 'kick', 'ban', 'unban', 'promote', 'demote', 'mute', 'unmute']);
const GLOBAL_TARGET_ACTIONS = new Set(['block', 'unblock']);

const SOURCE = fs.readFileSync(path.join(__dirname, '../common/policy/chat.dl'), 'utf8');
const groups = new Map();
const blocks = new Map([['alice', new Set()], ['bob', new Set()], ['carol', new Set()]]);
const dms = [];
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

function dispatcher(policy, socket, state, input) {
  if (!input || typeof input !== 'object') return send(socket, { status: 'invalid-request' });
  const { action } = input;
  const user = input.sender || input.user || state.sender;
  const dest = input.dest || input.target || '-';
  const isGlobal = GLOBAL_TARGET_ACTIONS.has(action) || action === 'dm';
  const group = isGlobal ? '-' : input.group;

  if (action === 'client-hello') {
    if (!PARTICIPANTS.has(user)) return send(socket, { status: 'invalid-request' });
    state.sender = user;
    clients.set(user, socket);
    return send(socket, { action: 'server-hello', sender: user });
  }

  if (!PARTICIPANTS.has(user) || typeof action !== 'string') return send(socket, { status: 'invalid-request' });
  if (!isGlobal && (typeof group !== 'string' || !group)) return send(socket, { status: 'invalid-request' });
  if ((action === 'gbroadcast' || action === 'dm') && (typeof input.msg !== 'string' || !input.msg.trim())) {
    return send(socket, { status: 'invalid-request' });
  }
  if ((GROUP_TARGET_ACTIONS.has(action) || isGlobal) && !PARTICIPANTS.has(dest)) {
    return send(socket, { status: 'invalid-request' });
  }
  if (!SIMPLE_ACTIONS.has(action) && !GROUP_TARGET_ACTIONS.has(action) && !isGlobal && action !== 'gbroadcast') {
    return send(socket, { status: 'invalid-request' });
  }

  clients.set(user, socket);
  const needsDest = GROUP_TARGET_ACTIONS.has(action) || isGlobal;
  const request = { user, action, group, dest: needsDest ? dest : '-' };
  const verdict = policy.decide(request, factsFor(group, groups, PARTICIPANTS, blocks));

  if (!verdict.allowed) {
    return send(socket, { status: 'denied', code: 'not-allowed', obstacles: verdict.obstacles });
  }

  if (action === 'block') { blocks.get(user).add(dest); return send(socket, { status: 'ok', action, dest }); }
  if (action === 'unblock') { blocks.get(user).delete(dest); return send(socket, { status: 'ok', action, dest }); }
  if (action === 'dm') {
    dms.push({ ts: Date.now(), from: user, to: dest, msg: input.msg });
    for (const r of verdict.recipients) send(clients.get(r), { status: 'dm', from: user, msg: input.msg });
    return send(socket, { status: 'delivered', count: verdict.recipients.length });
  }

  if (action === 'cgroupe') {
    const g = createGroup(group, user);
    recordState(g, 'cgroupe', user);
    groups.set(group, g);
    return send(socket, { status: 'ok', action, group });
  }

  const g = groups.get(group);
  if (action === 'join') { g.invited.delete(user); g.members.add(user); g.roles.set(user, 'member'); }
  else if (action === 'leave') { g.members.delete(user); g.roles.delete(user); g.muted.delete(user); }
  else if (action === 'members') return send(socket, { status: 'ok', members: Object.fromEntries(g.roles) });
  else if (action === 'msgs') return send(socket, { status: 'ok', msgs: g.messages });
  else if (action === 'states') return send(socket, { status: 'ok', states: g.states });
  else if (action === 'gbroadcast') {
    g.messages.push({ ts: Date.now(), from: user, msg: input.msg, recipients: verdict.recipients });
    for (const r of verdict.recipients) send(clients.get(r), { status: 'message', group, from: user, msg: input.msg });
    return send(socket, { status: 'delivered', count: verdict.recipients.length });
  } else if (action === 'invite') g.invited.add(dest);
  else if (action === 'kick') { g.members.delete(dest); g.roles.delete(dest); g.muted.delete(dest); }
  else if (action === 'ban') { g.members.delete(dest); g.roles.delete(dest); g.invited.delete(dest); g.muted.delete(dest); g.banned.add(dest); }
  else if (action === 'unban') g.banned.delete(dest);
  else if (action === 'promote') g.roles.set(dest, 'admin');
  else if (action === 'demote') g.roles.set(dest, 'member');
  else if (action === 'mute') g.muted.add(dest);
  else if (action === 'unmute') g.muted.delete(dest);

  recordState(g, action, user, GROUP_TARGET_ACTIONS.has(action) ? dest : '-');
  return send(socket, { status: 'ok', action, group, ...(GROUP_TARGET_ACTIONS.has(action) && { dest }) });
}

(async () => {
  const policy = await Policy.load(DOMAIN, SOURCE);
  net.createServer((socket) => {
    const state = { sender: null };
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try { dispatcher(policy, socket, state, JSON.parse(line)); }
        catch { send(socket, { status: 'invalid-request' }); }
      }
    });
  }).listen(PORT, HOST, () => console.log(`Serveur en écoute sur ${HOST}:${PORT}`));
})();

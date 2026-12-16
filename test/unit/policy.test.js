'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Policy } = require('../../src/common/policy/policy');
const { DOMAIN } = require('../../src/common/policy/domain');

const SOURCE = fs.readFileSync(path.join(__dirname, '../../src/common/policy/chat.dl'), 'utf8');
const fact = (predicate, ...terms) => ({ predicate, terms });

describe('Politique : règles par commande (Étapes 2 et 4)', function () {
  let policy;

  before(async function () { policy = await Policy.load(DOMAIN, SOURCE); });
  after(function () { policy.close(); });

  const baseAtelier = [
    fact('group', 'atelier'),
    fact('member', 'atelier', 'alice'),
    fact('role', 'atelier', 'alice', 'owner'),
    fact('member', 'atelier', 'bob'),
    fact('role', 'atelier', 'bob', 'member'),
  ];

  describe('gbroadcast et consultation (members, msgs, states)', function () {
    it('permet à un membre d’écrire et livre aux autres membres', function () {
      const verdict = policy.decide(
        { user: 'alice', action: 'gbroadcast', group: 'atelier' },
        baseAtelier,
      );
      assert.equal(verdict.allowed, true);
      assert.deepEqual(verdict.recipients, ['bob']);
    });

    it('refuse à un non-membre et indique le fait manquant', function () {
      const verdict = policy.decide(
        { user: 'carol', action: 'gbroadcast', group: 'atelier' },
        [fact('group', 'atelier'), fact('member', 'atelier', 'alice')],
      );
      assert.equal(verdict.allowed, false);
      assert.equal(verdict.obstacles[0].predicate, 'member');
    });

    it('autorise un membre à lire members, msgs et states, mais refuse à Carol', function () {
      for (const action of ['members', 'msgs', 'states']) {
        assert.equal(policy.decide({ user: 'bob', action, group: 'atelier' }, baseAtelier).allowed, true);
        assert.equal(policy.decide({ user: 'carol', action, group: 'atelier' }, baseAtelier).allowed, false);
      }
    });
  });

  describe('cgroupe, join et leave', function () {
    it('autorise cgroupe si le nom est libre, refuse s’il existe déjà', function () {
      assert.equal(policy.decide({ user: 'carol', action: 'cgroupe', group: 'projet' }, baseAtelier).allowed, true);
      assert.equal(policy.decide({ user: 'carol', action: 'cgroupe', group: 'atelier' }, baseAtelier).allowed, false);
    });

    it('autorise join uniquement sur invitation et sans bannissement', function () {
      assert.equal(policy.decide({ user: 'carol', action: 'join', group: 'atelier' }, baseAtelier).allowed, false);
      assert.equal(
        policy.decide({ user: 'carol', action: 'join', group: 'atelier' }, [...baseAtelier, fact('invited', 'atelier', 'carol')]).allowed,
        true,
      );
      assert.equal(
        policy.decide(
          { user: 'carol', action: 'join', group: 'atelier' },
          [...baseAtelier, fact('invited', 'atelier', 'carol'), fact('banned', 'atelier', 'carol')],
        ).allowed,
        false,
      );
    });

    it('autorise un membre à quitter (leave) mais interdit au owner', function () {
      assert.equal(policy.decide({ user: 'bob', action: 'leave', group: 'atelier' }, baseAtelier).allowed, true);
      assert.equal(policy.decide({ user: 'alice', action: 'leave', group: 'atelier' }, baseAtelier).allowed, false);
    });
  });

  describe('Modération : invite, kick, ban, unban', function () {
    it('autorise Alice (owner) à inviter Carol, mais refuse à Bob (member)', function () {
      assert.equal(policy.decide({ user: 'alice', action: 'invite', group: 'atelier', dest: 'carol' }, baseAtelier).allowed, true);
      assert.equal(policy.decide({ user: 'bob', action: 'invite', group: 'atelier', dest: 'carol' }, baseAtelier).allowed, false);
    });

    it('autorise Alice à kick Bob, mais interdit de kick le owner', function () {
      assert.equal(policy.decide({ user: 'alice', action: 'kick', group: 'atelier', dest: 'bob' }, baseAtelier).allowed, true);
      assert.equal(
        policy.decide(
          { user: 'bob', action: 'kick', group: 'atelier', dest: 'alice' },
          [fact('group', 'atelier'), fact('member', 'atelier', 'alice'), fact('role', 'atelier', 'alice', 'owner'), fact('member', 'atelier', 'bob'), fact('role', 'atelier', 'bob', 'admin')],
        ).allowed,
        false,
      );
    });

    it('gère ban et unban correctement', function () {
      assert.equal(policy.decide({ user: 'alice', action: 'ban', group: 'atelier', dest: 'carol' }, baseAtelier).allowed, true);
      assert.equal(policy.decide({ user: 'alice', action: 'unban', group: 'atelier', dest: 'carol' }, baseAtelier).allowed, false);
      assert.equal(
        policy.decide({ user: 'alice', action: 'unban', group: 'atelier', dest: 'carol' }, [...baseAtelier, fact('banned', 'atelier', 'carol')]).allowed,
        true,
      );
    });
  });

  describe('Hiérarchie et sourdine (Étape 4 : promote, demote, mute, unmute)', function () {
    it('réserve promote et demote au owner', function () {
      assert.equal(policy.decide({ user: 'alice', action: 'promote', group: 'atelier', dest: 'bob' }, baseAtelier).allowed, true);
      assert.equal(policy.decide({ user: 'bob', action: 'promote', group: 'atelier', dest: 'bob' }, baseAtelier).allowed, false);

      const avecBobAdmin = [
        fact('group', 'atelier'),
        fact('member', 'atelier', 'alice'),
        fact('role', 'atelier', 'alice', 'owner'),
        fact('member', 'atelier', 'bob'),
        fact('role', 'atelier', 'bob', 'admin'),
      ];
      assert.equal(policy.decide({ user: 'alice', action: 'demote', group: 'atelier', dest: 'bob' }, avecBobAdmin).allowed, true);
    });

    it('respecte la hiérarchie stricte (owner > admin > member) pour mute', function () {
      const troisNiveaux = [
        fact('group', 'atelier'),
        fact('member', 'atelier', 'alice'), fact('role', 'atelier', 'alice', 'owner'),
        fact('member', 'atelier', 'bob'), fact('role', 'atelier', 'bob', 'admin'),
        fact('member', 'atelier', 'carol'), fact('role', 'atelier', 'carol', 'member'),
      ];
      assert.equal(policy.decide({ user: 'bob', action: 'mute', group: 'atelier', dest: 'carol' }, troisNiveaux).allowed, true);
      assert.equal(policy.decide({ user: 'bob', action: 'mute', group: 'atelier', dest: 'alice' }, troisNiveaux).allowed, false);
      assert.equal(policy.decide({ user: 'alice', action: 'mute', group: 'atelier', dest: 'bob' }, troisNiveaux).allowed, true);
    });

    it('bloque gbroadcast pour un member muet mais pas pour un admin muet', function () {
      const bobMuet = [...baseAtelier, fact('muted', 'atelier', 'bob')];
      assert.equal(policy.decide({ user: 'bob', action: 'gbroadcast', group: 'atelier' }, bobMuet).allowed, false);

      const bobAdminMuet = [
        fact('group', 'atelier'),
        fact('member', 'atelier', 'alice'), fact('role', 'atelier', 'alice', 'owner'),
        fact('member', 'atelier', 'bob'), fact('role', 'atelier', 'bob', 'admin'),
        fact('muted', 'atelier', 'bob'),
      ];
      assert.equal(policy.decide({ user: 'bob', action: 'gbroadcast', group: 'atelier' }, bobAdminMuet).allowed, true);
    });

    it('autorise unmute par le staff si la cible est muette', function () {
      const bobMuet = [...baseAtelier, fact('muted', 'atelier', 'bob')];
      assert.equal(policy.decide({ user: 'alice', action: 'unmute', group: 'atelier', dest: 'bob' }, bobMuet).allowed, true);
      assert.equal(policy.decide({ user: 'bob', action: 'unmute', group: 'atelier', dest: 'bob' }, bobMuet).allowed, false);
    });
  });

  describe("Messagerie privée et blocage (Étape 5 : dm, block, unblock)", function () {
    const users = [fact("account", "alice"), fact("account", "bob"), fact("account", "carol")];

    it("autorise un message privé entre deux utilisateurs distincts non bloqués", function () {
      const verdict = policy.decide({ user: "alice", action: "dm", dest: "carol" }, users);
      assert.equal(verdict.allowed, true);
      assert.deepEqual(verdict.recipients, ["carol"]);
      assert.equal(policy.decide({ user: "alice", action: "dm", dest: "alice" }, users).allowed, false);
    });

    it("refuse le dm si le destinataire a bloqué l’expéditeur ou inversement", function () {
      const carolBloqueAlice = [...users, fact("blocked", "carol", "alice")];
      assert.equal(policy.decide({ user: "alice", action: "dm", dest: "carol" }, carolBloqueAlice).allowed, false);
      assert.equal(policy.decide({ user: "carol", action: "dm", dest: "alice" }, carolBloqueAlice).allowed, false);
    });

    it("gère block et unblock sans permettre de s’auto-bloquer", function () {
      assert.equal(policy.decide({ user: "alice", action: "block", dest: "alice" }, users).allowed, false);
      assert.equal(policy.decide({ user: "alice", action: "block", dest: "carol" }, users).allowed, true);
      assert.equal(policy.decide({ user: "alice", action: "unblock", dest: "carol" }, users).allowed, false);
      assert.equal(
        policy.decide({ user: "alice", action: "unblock", dest: "carol" }, [...users, fact("blocked", "alice", "carol")]).allowed,
        true,
      );
    });
  });
});

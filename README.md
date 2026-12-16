# TP_POLICIES — Serveur de messagerie TCP avec contrôle d'accès Datalog

Serveur de messagerie temps réel en **Node.js** (`node:net`) dont toutes les décisions d'autorisation et de routage des messages sont déléguées à un moteur déclaratif **Maelys Datalog** (`@maelys-dev/datalog`).

## Fonctionnement

1. **Réception TCP (NDJSON)** : Le serveur écoute sur `127.0.0.1:7011` (configurable via `PORT`) et découpe le flux TCP ligne par ligne (`\n`).
2. **Authentification de session** : Le client envoie `{"sender":"alice","action":"client-hello"}` et reçoit `{"action":"server-hello","sender":"alice"}`.
3. **Évaluation déclarative (`policy.decide`)** :
   * `factsFor(...)` convertit l'état courant du serveur (`groups`, `roles`, `invited`, `banned`, `muted`, `blocks`) en faits Datalog.
   * Le moteur Datalog évalue `chat.dl` et retourne `{ allowed, recipients, obstacles }`.
4. **Exécution ou refus** :
   * Si `allowed === true`, le serveur applique la mutation en mémoire et diffuse le message aux `recipients` calculés par `deliver(D)`.
   * Si `allowed === false`, le serveur renvoie `{"status":"denied","code":"not-allowed","obstacles":[...]}` sans modifier l'état.

## Commandes supportées

| Catégorie | Actions | Exemple JSON |
| :--- | :--- | :--- |
| **Handshake** | `client-hello` | `{"sender":"alice","action":"client-hello"}` |
| **Groupes** | `cgroupe`, `join`, `leave` | `{"sender":"carol","action":"cgroupe","group":"projet"}` |
| **Consultation** | `members`, `msgs`, `states` | `{"sender":"alice","action":"members","group":"atelier"}` |
| **Diffusion** | `gbroadcast` | `{"sender":"alice","action":"gbroadcast","group":"atelier","msg":"Salut"}` |
| **Modération** | `invite`, `kick`, `ban`, `unban` | `{"sender":"alice","action":"invite","group":"atelier","dest":"carol"}` |
| **Hiérarchie** | `promote`, `demote`, `mute`, `unmute` | `{"sender":"alice","action":"mute","group":"atelier","dest":"bob"}` |
| **Privé & Blocage** | `dm`, `block`, `unblock` | `{"sender":"alice","action":"dm","dest":"carol","msg":"Hello"}` |

## Démarrage et tests

```bash
# 1. Lancer les 16 tests unitaires Mocha
npm test

# 2. Démarrer le serveur (Terminal 1)
npm run serve

# 3. Lancer le client (Terminal 2)
npm run client -- alice
```

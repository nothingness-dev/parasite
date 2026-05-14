<div align="center">
╔══════════════════════════════════════════╗
║ 🦠 P A R A S I T E 🦠 ║
║ Trust No One. Survive. ║
║ A Social Deduction Multiplayer Game ║
╚══════════════════════════════════════════╝

text

[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat&logo=nodedotjs)](https://nodejs.org)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.x-010101?style=flat&logo=socketdotio)](https://socket.io)
[![Express](https://img.shields.io/badge/Express-4.x-000000?style=flat&logo=express)](https://expressjs.com)
[![License](https://img.shields.io/badge/License-MIT-purple.svg)](LICENSE)

<br>

<img src="https://img.shields.io/badge/RAM-256MB-success?style=flat-square" alt="RAM">
<img src="https://img.shields.io/badge/CPU-0.1vCPU-success?style=flat-square" alt="CPU">
<img src="https://img.shields.io/badge/Storage-50MB-success?style=flat-square" alt="Storage">
<img src="https://img.shields.io/badge/Players-10/room-blue?style=flat-square" alt="Players">

</div>

---

## 📖 THE LORE

_Aboard Station K-7, a research facility floating in the void, something has gone terribly wrong._

_The crew of 4-10 members was tasked with maintaining the station's critical systems. But among them, parasites have awakened. These creatures can mimic human behavior perfectly, lurking in the shadows, waiting for the perfect moment to strike._

_Crewmates must complete their tasks to keep the station alive. Parasites must eliminate the crew — silently, strategically, without being caught._

_No one knows who to trust. Every shadow hides a threat. Every room could be a trap._

**_The station's fate hangs in the balance. Will humanity survive, or will the parasites consume all?_**

---

## 🎮 GAMEPLAY

### The Station (6 Rooms)

| Room            | Purpose             | Sabotage Fix |
| --------------- | ------------------- | ------------ |
| 🔬 **Lab**      | Research & Analysis | Fix Lights   |
| ⚛️ **Reactor**  | Power Core          | Fix Reactor  |
| 🔒 **Security** | Surveillance        | Unlock Doors |
| 📦 **Storage**  | Supplies & Cargo    | -            |
| 🏥 **MedBay**   | Medical Treatment   | -            |
| 📡 **Comms**    | Communication Hub   | Fix Comms    |

### Two Roles. One Survivor.

|                   | CREWMATE (Human)                     | PARASITE                               |
| ----------------- | ------------------------------------ | -------------------------------------- |
| **Goal**          | Complete all tasks                   | Eliminate the crew                     |
| **Abilities**     | Tasks, Report Bodies, Fix Sabotages  | Kill, Sabotage, Fake Tasks             |
| **Knowledge**     | Knows nothing                        | Knows other parasites                  |
| **Win Condition** | All tasks done OR all parasites dead | Parasites ≥ Humans OR Reactor meltdown |

### Core Mechanics

┌─────────────────────────────────────────────────┐
│ │
│ MOVE → ROOMS → TASKS → SABOTAGE → KILL │
│ ↓ ↓ ↓ ↓ ↓ │
│ REPORT → MEETING → VOTE → EJECT → REPEAT │
│ │
└─────────────────────────────────────────────────┘

text

- **Room-Based Movement**: 2-second travel time between rooms
- **Hidden Information**: You only see who's in YOUR room
- **Dead Bodies**: Hidden until discovered & reported
- **Task Redistribution**: Dead crewmates' tasks go to survivors
- **Ghost Chat**: Dead players communicate in secret
- **Sabotage Effects**: Lights out (50% task fail), Comms down (no chat), Locked doors, Reactor meltdown

---

## 🚀 QUICK DEPLOY

### Local Development

````bash
# Clone the repository
git clone https://github.com/YOUR_USER/parasite.git
cd parasite

# Install dependencies
npm install

# Start the server
node server.js

# Open in browser
# http://localhost:3000
Deploy to Render (Free)
https://render.com/images/deploy-to-render-button.svg

yaml
# render.yaml
services:
  - type: web
    name: parasite
    env: node
    buildCommand: npm install
    startCommand: node server.js
    plan: free
Manual Setup:

Push code to GitHub

Go to render.com

New → Web Service → Connect your repo

Set Build: npm install, Start: node server.js

Deploy! 🎉

Deploy to Railway
bash
# From your project folder
railway login
railway init
railway up
Deploy to Fly.io
bash
fly launch
# Follow prompts, select Node.js
fly deploy
Deploy to Any VPS
bash
# SSH into your server
ssh user@your-server

# Install Node.js 22.x
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Clone and setup
git clone https://github.com/YOUR_USER/parasite.git
cd parasite
npm install

# Run with PM2 (recommended)
npm install -g pm2
pm2 start server.js --name parasite
pm2 save
pm2 startup
⚙️ CONFIGURATION
All settings in server/utils/Constants.js:

javascript
{
  MIN_PLAYERS: 4,           // Minimum to start game
  MAX_PLAYERS: 10,          // Maximum per room
  MEETING_DURATION: 30000,  // 30 seconds discussion
  VOTING_DURATION: 20000,   // 20 seconds to vote
  KILL_COOLDOWN: 45000,     // 45 seconds between kills
  SABOTAGE_COOLDOWN: 45000, // 45 seconds between sabotages
  TASK_COOLDOWN: 3000,      // 3 seconds between tasks
  TASKS_PER_PLAYER: 3,      // Tasks assigned per human
  REACTOR_TIMER: 45000      // 45 seconds before reactor explodes
}
📊 RESOURCE USAGE
Players	RAM	CPU	Bandwidth
10	~50 MB	~1%	~5 KB/s
100	~150 MB	~5%	~50 KB/s
500	~300 MB	~15%	~250 KB/s
Runs on anything. A $4 VPS handles 50+ concurrent rooms.

🏗️ ARCHITECTURE
text
┌──────────────────────────────────────────────┐
│                   CLIENT                      │
│         (Vanilla HTML/CSS/JS)                 │
│   Socket.IO Client ←→ Socket.IO Server       │
└──────────────────┬───────────────────────────┘
                   │
┌──────────────────▼───────────────────────────┐
│                  SERVER                       │
│              (Node.js + Express)              │
│                                               │
│  ┌─────────┐  ┌──────────┐  ┌─────────────┐ │
│  │  Rooms   │  │ Systems  │  │    Core      │ │
│  │ Manager  │  │ • Tasks   │  │ • GameState  │ │
│  │          │  │ • Sabotage│  │ • Validator  │ │
│  │ Players  │  │ • Voting  │  │ • Phases     │ │
│  │ Manager  │  │           │  │              │ │
│  └─────────┘  └──────────┘  └─────────────┘ │
└──────────────────────────────────────────────┘
# PARASITE — Trust No One. Survive.

text

## Table of contents
- [Features](#features)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Gameplay](#gameplay)
- [Architecture & Structure](#architecture--structure)
- [Deployment](#deployment)
- [Contributing](#contributing)
- [License](#license)
parasite/
├── server.js                    # Entry point
├── package.json                 # Dependencies
├── public/                      # Frontend
│   ├── index.html              # Main HTML
│   ├── css/style.css           # Styling
│   └── js/client.js            # Game client
└── server/                      # Backend
    ├── core/                    # Core logic
    │   ├── GameState.js        # Game state management
    │   ├── PhaseManager.js     # Phase transitions
    │   └── EventValidator.js   # Input validation
    ├── rooms/
    ├── systems/                 # Game systems
    │   ├── TaskSystem.js       # Task generation & completion
- Fast, in-memory game server (no database required).
- Real-time gameplay using Socket.IO.
- Room management, meetings, voting, sabotages, and tasks.
- Small footprint — runs on modest VPS instances.
    │   ├── SabotageSystem.js   # Sabotage mechanics
    │   ├── VotingSystem.js     # Voting logic
Prerequisites: Node.js 22.x and npm.

Clone, install, and run locally:

```bash
git clone https://github.com/YOUR_USER/parasite.git
cd parasite
npm install
node server.js
# then open http://localhost:3000
````

For development with auto-reload:

```bash
npm install -g nodemon
nodemon server.js
```

    │   └── (InfectionSystem)   # (Deprecated - now kill-based)
    ├── state/
    │   └── PlayerManager.js    # Player state
    └── utils/
        └── Constants.js        # Configuration

🎯 WIN CONDITIONS
Crewmates Win When:
✅ All tasks are completed

✅ All parasites are eliminated

Parasites Win When:
🦠 Number of parasites ≥ number of humans

☢️ Reactor meltdown is not fixed in time

📝 GAME RULES
Don't reveal your role - Bluffing is key

- Players: 4–10 per room.
- Roles: Crewmates (complete tasks & vote) vs Parasites (sabotage & eliminate).
- Win conditions:
  - Crewmates: complete all tasks or eliminate all parasites.
  - Parasites: reach parity with crewmates or cause an unrepaired reactor meltdown.

Quick room list: Lab, Reactor, Security, Storage, MedBay, Comms.

Core loop: move → tasks → report → meeting → vote → eject.
Dead players can't talk in normal chat (only Ghost Chat)

Server: Node.js + Express + Socket.IO. No external DB — all state is in memory.

Key folders:

- `server/core` — game state & validation
- `server/rooms` — room manager
- `server/systems` — tasks, sabotages, voting, etc.
- `server/state` — player state
- `public` — client (HTML/CSS/JS)

Inspect: `server/core/GameState.js` for core game logic.
You can't vote for yourself in meetings

Quick options: Render, Railway, Fly.io — set start command to `node server.js`.

For a persistent production service, run under `pm2`:

```bash
npm install -g pm2
pm2 start server.js --name parasite
pm2 save
pm2 startup
```

Bodies stay hidden until someone reports them

- Open issues for bugs and feature requests.
- Fork, create a feature branch, and submit a pull request.
- Keep changes focused and include small, testable commits.
  Tasks redistribute when a crewmate dies

MIT — see the `LICENSE` file.
Sabotages require specific rooms to fix
Made with ❤️ — enjoy the chaos.
Lights out = 50% task failure

Comms down = No one can chat

Reactor meltdown = Everyone dies if not fixed

🔧 TECH STACK
Layer Technology
Backend Node.js, Express
Real-time Socket.IO
Frontend Vanilla HTML, CSS, JavaScript
No Database All state in memory
No Build Tools Zero config needed
🌐 BROWSER SUPPORT
Browser Status
Chrome 90+ ✅
Firefox 90+ ✅
Safari 15+ ✅
Edge 90+ ✅
Mobile Chrome ✅
Mobile Safari ✅
🎨 THEME
Dark sci-fi interface with:

Cyberpunk-inspired color palette

Smooth animations and transitions

Responsive design (mobile-friendly)

SVG icons throughout

Glass-morphism notifications

👥 PLAYER COUNT
Players Parasites
4-6 1
7-8 2
9-10 3
📜 LICENSE
MIT - Free to use, modify, and distribute.

<div align="center">
text
╔══════════════════════════════════════════╗
║  "In space, no one can hear you scream. ║
║   But they can see you vote."           ║
╚══════════════════════════════════════════╝
Made with ❤️ for late-night gaming sessions

Report Bug · Request Feature · Play Now

</div> ```

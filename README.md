# 🦠 PARASITE
### Trust No One. Survive.
*A Social Deduction Multiplayer Game*

[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat&logo=nodedotjs)](https://nodejs.org)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.x-010101?style=flat&logo=socketdotio)](https://socket.io)
[![Express](https://img.shields.io/badge/Express-4.x-000000?style=flat&logo=express)](https://expressjs.com)
[![License](https://img.shields.io/badge/License-MIT-purple.svg)](LICENSE)

![RAM](https://img.shields.io/badge/RAM-256MB-success?style=flat-square)
![CPU](https://img.shields.io/badge/CPU-0.1vCPU-success?style=flat-square)
![Storage](https://img.shields.io/badge/Storage-50MB-success?style=flat-square)
![Players](https://img.shields.io/badge/Players-10%2Froom-blue?style=flat-square)

---

## 📖 The Lore

*Aboard Station K-7, a research facility floating in the void, something has gone terribly wrong.*

*The crew of 4–10 members was tasked with maintaining the station's critical systems. But among them, parasites have awakened — creatures that mimic human behavior perfectly, lurking in the shadows, waiting for the perfect moment to strike.*

*Crewmates must complete their tasks to keep the station alive. Parasites must eliminate the crew — silently, strategically, without being caught.*

*No one knows who to trust. Every shadow hides a threat. Every room could be a trap.*

**The station's fate hangs in the balance. Will humanity survive, or will the parasites consume all?**

---

## 📸 Screenshots

<div align="center">

![Lobby](docs/screenshots/lobby.png)
*Lobby — waiting for players to join*

![Gameplay](docs/screenshots/gameplay.png)
*In-game view — move between rooms, complete tasks*

![Sabotage](docs/screenshots/sabotage.png)
*Reactor meltdown — fix it or everyone dies*

![Result](docs/screenshots/Result.png)
*Result page — which team won*

</div>

---

## 🎮 Gameplay

### The Station — 6 Rooms

| Room | Function | Sabotage Fix |
|------|----------|--------------|
| 🔬 **Lab** | Research & Analysis | Fix Lights |
| ⚛️ **Reactor** | Power Core | Fix Reactor |
| 🔒 **Security** | Surveillance | Unlock Doors |
| 📦 **Storage** | Supplies & Cargo | — |
| 🏥 **MedBay** | Medical Treatment | — |
| 📡 **Comms** | Communication Hub | Fix Comms |

---

### Two Roles. One Survivor.

<div align="center">

![Crewmate View](docs/screenshots/role-crewmate.png) &nbsp;&nbsp; ![Parasite View](docs/screenshots/role-parasite.png)

*Up: Crewmate view — tasks and map. Down: Parasite view — kill cooldown and sabotage panel.*

</div>

**🧑‍🚀 Crewmate (Human)**
- **Goal:** Complete all tasks
- **Abilities:** Tasks, Report Bodies, Fix Sabotages
- **Knowledge:** Knows nothing
- **Win Condition:** All tasks done, or all parasites eliminated

**🦠 Parasite**
- **Goal:** Eliminate the crew
- **Abilities:** Kill, Sabotage, Fake Tasks
- **Knowledge:** Knows other parasites
- **Win Condition:** Parasites ≥ Humans, or Reactor meltdown

---

### Core Loop

```
MOVE → ROOMS → TASKS → SABOTAGE → KILL
  ↓
REPORT → MEETING → VOTE → EJECT → REPEAT
```

- **Room-Based Movement** — 2-second travel time between rooms
- **Hidden Information** — You only see who's in *your* room
- **Dead Bodies** — Hidden until discovered and reported
- **Task Redistribution** — Dead crewmates' tasks go to survivors
- **Ghost Chat** — Dead players communicate in secret
- **Sabotage Effects** — Lights out (50% task fail), Comms down (no chat), Locked doors, Reactor meltdown

---

## 🏆 Win Conditions

**Crewmates win when:**
- ✅ All tasks are completed
- ✅ All parasites are eliminated

**Parasites win when:**
- 🦠 Parasites ≥ Humans
- ☢️ Reactor meltdown is not fixed in time

---

## 📝 Game Rules

- Don't reveal your role — bluffing is key
- Dead players can't talk in normal chat (Ghost Chat only)
- You can't vote for yourself in meetings
- Bodies stay hidden until someone reports them
- Tasks redistribute when a crewmate dies
- Sabotages require specific rooms to fix
- Lights out → 50% task failure chance
- Comms down → No one can chat
- Reactor meltdown → Everyone dies if not fixed in time

---

## 👥 Player Count & Parasite Scaling

| Players | Parasites |
|---------|-----------|
| 4–6 | 1 |
| 7–8 | 2 |
| 9–10 | 3 |

---

## 🚀 Quick Deploy

### Local Development

```bash
# Clone the repository
git clone https://github.com/YOUR_USER/parasite.git
cd parasite

# Install dependencies
npm install

# Start the server
node server.js

# Open in browser: http://localhost:3000
```

For development with auto-reload:

```bash
npm install -g nodemon
nodemon server.js
```

---

### ☁️ Deploy to Render (Free)

Create a `render.yaml` in your project root:

```yaml
services:
  - type: web
    name: parasite
    env: node
    buildCommand: npm install
    startCommand: node server.js
    plan: free
```

Then:
1. Push code to GitHub
2. Go to [render.com](https://render.com)
3. New → Web Service → Connect your repo
4. Set Build: `npm install`, Start: `node server.js`
5. Deploy 🎉

---

### 🚄 Deploy to Railway

```bash
railway login
railway init
railway up
```

### 🪰 Deploy to Fly.io

```bash
fly launch
fly deploy
```

### 🖥️ Deploy to Any VPS

```bash
# SSH into your server and install Node.js 22.x
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# Clone and setup
git clone https://github.com/YOUR_USER/parasite.git
cd parasite
npm install

# Run with PM2 (recommended for production)
npm install -g pm2
pm2 start server.js --name parasite
pm2 save
pm2 startup
```

---

## ⚙️ Configuration

All settings live in `server/utils/Constants.js`:

```javascript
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
```

---

## 📊 Resource Usage

| Players | RAM | CPU | Bandwidth |
|---------|-----|-----|-----------|
| 10 | ~50 MB | ~1% | ~5 KB/s |
| 100 | ~150 MB | ~5% | ~50 KB/s |
| 500 | ~300 MB | ~15% | ~250 KB/s |

Runs on anything. A $4 VPS handles 50+ concurrent rooms.

---

## 🏗️ Architecture

```
Client (Vanilla HTML / CSS / JS)
  └── Socket.IO Client ↔ Socket.IO Server

Server (Node.js + Express)
  ├── Rooms Manager       — room lifecycle, player tracking
  ├── Player Manager      — player state
  └── Systems
        ├── TaskSystem    — task generation & completion
        ├── SabotageSystem — sabotage mechanics
        ├── VotingSystem  — voting logic
        ├── GameState     — core game state management
        ├── PhaseManager  — phase transitions
        └── EventValidator — input validation
```

### Project Structure

```
parasite/
├── server.js                    # Entry point
├── package.json                 # Dependencies
├── public/                      # Frontend
│   ├── index.html               # Main HTML
│   ├── css/style.css            # Styling
│   └── js/client.js             # Game client
└── server/                      # Backend
    ├── core/
    │   ├── GameState.js         # Game state management
    │   ├── PhaseManager.js      # Phase transitions
    │   └── EventValidator.js    # Input validation
    ├── rooms/                   # Room manager
    ├── systems/
    │   ├── TaskSystem.js        # Task generation & completion
    │   ├── SabotageSystem.js    # Sabotage mechanics
    │   └── VotingSystem.js      # Voting logic
    ├── state/
    │   └── PlayerManager.js     # Player state
    └── utils/
        └── Constants.js         # Configuration
```

---

## 🔧 Tech Stack

| Layer | Technology |
|-------|------------|
| Backend | Node.js, Express |
| Real-time | Socket.IO |
| Frontend | Vanilla HTML, CSS, JavaScript |
| Persistence | None — all state in memory |
| Build Tools | None — zero config needed |

---

## 🌐 Browser Support

| Browser | Status |
|---------|--------|
| Chrome 90+ | ✅ |
| Firefox 90+ | ✅ |
| Safari 15+ | ✅ |
| Edge 90+ | ✅ |
| Mobile Chrome | ✅ |
| Mobile Safari | ✅ |

---

## 🎨 Theme

Dark sci-fi interface featuring:
- Cyberpunk-inspired color palette
- Smooth animations and transitions
- Responsive design (mobile-friendly)
- SVG icons throughout
- Glass-morphism notifications

---

## 🤝 Contributing

- Open issues for bugs and feature requests
- Fork, create a feature branch, and submit a pull request
- Keep changes focused and include small, testable commits

---

## 📜 License

MIT — free to use, modify, and distribute. See the `LICENSE` file.

---

<div align="center">

*"In space, no one can hear you scream.*
*But they can see you vote."*

Made with ❤️ for late-night gaming sessions

[Report Bug](../../issues) · [Request Feature](../../issues) · [Play Now](#)

</div>
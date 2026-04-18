# FreeChat

A private, real-time chat app with a WeChat-inspired interface. Supports direct messages, group chats, a social feed, and an AI assistant powered by Claude.

## Features

- **Real-time messaging** — direct and group chats via Socket.io
- **Friends system** — send/accept friend requests, see online contacts
- **Social feed** — post updates, like and comment in real time
- **Claude AI chat** — built-in AI assistant (requires Anthropic API key)
- **WeChat-style UI** — icon nav rail, clean light theme, green bubbles

## Tech Stack

- **Backend:** Node.js, Express, Socket.io, SQLite (better-sqlite3), JWT auth, bcrypt
- **Frontend:** React, Vite, CSS (no UI framework)

## Getting Started

### 1. Clone and install

```bash
git clone https://github.com/avatarofwrath420/FreeChat.git
cd FreeChat
npm install
cd client && npm install && cd ..
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```
ANTHROPIC_API_KEY=your_key_here   # get one at console.anthropic.com
JWT_SECRET=your_random_secret     # use a long random string
PORT=3001
```

### 3. Run in development

```bash
# Terminal 1 — backend
node server/index.js

# Terminal 2 — frontend
cd client && npm run dev
```

Open [http://localhost:5173](http://localhost:5173)

### 4. Run in production

```bash
cd client && npm run build && cd ..
NODE_ENV=production node server/index.js
```

Open [http://localhost:3001](http://localhost:3001)

### 5. Share with friends (optional)

Use [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/do-more-with-tunnels/trycloudflare/) to expose the app without a server:

```bash
cloudflared tunnel --url http://localhost:3001
```

Share the generated `trycloudflare.com` URL with friends.

## Project Structure

```
FreeChat/
├── server/
│   ├── index.js      # Express + Socket.io server
│   └── db.js         # SQLite setup
├── client/
│   └── src/
│       ├── components/
│       │   ├── Layout.jsx
│       │   ├── Sidebar.jsx       # Nav rail + conversation list
│       │   ├── ChatWindow.jsx    # Message UI
│       │   ├── Feed.jsx          # Social feed
│       │   ├── Login.jsx
│       │   └── Register.jsx
│       ├── contexts/
│       │   └── AuthContext.jsx   # Auth + API client
│       ├── socket.js             # Socket.io client
│       └── index.css
├── .env.example
└── package.json
```

## License

MIT

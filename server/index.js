// Suppress Node.js experimental warnings
process.removeAllListeners('warning');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const rateLimit = require('express-rate-limit');
const Anthropic = require('@anthropic-ai/sdk');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const isDev = process.env.NODE_ENV !== 'production';
const io = new Server(server, {
  cors: isDev ? { origin: 'http://localhost:5173', methods: ['GET', 'POST'] } : { origin: '*' },
});

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const JWT_SECRET = process.env.JWT_SECRET || 'freechat-dev-secret-change-in-prod';
const PORT = process.env.PORT || 3001;

app.use(cors(isDev ? { origin: 'http://localhost:5173' } : { origin: '*' }));
app.use(express.json());

// Rate limiting — 20 auth attempts per 15 minutes per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/login', authLimiter);
app.use('/api/register', authLimiter);

// Serve built client in production
if (!isDev) {
  const clientDist = path.join(__dirname, '../client/dist');
  app.use(express.static(clientDist));
}

// ── Auth middleware ──────────────────────────────────────────────────────────
const authenticate = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

const AVATAR_COLORS = ['#07C160', '#1890FF', '#FF6B6B', '#FFA940', '#9B59B6', '#E67E22', '#16A085'];

// ── Auth ─────────────────────────────────────────────────────────────────────
app.post('/api/register', async (req, res) => {
  const { username, display_name, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  if (username.length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters' });

  try {
    const hash = await bcrypt.hash(password, 10);
    const id = uuidv4();
    const avatar_color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const name = (display_name || username).trim();

    db.prepare('INSERT INTO users (id, username, display_name, password_hash, avatar_color) VALUES (?, ?, ?, ?, ?)')
      .run(id, username.toLowerCase().trim(), name, hash, avatar_color);

    const token = jwt.sign({ id, username: username.toLowerCase().trim(), display_name: name }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { id, username: username.toLowerCase().trim(), display_name: name, avatar_color } });
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(400).json({ error: 'Username already taken' });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.toLowerCase().trim());
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

  const token = jwt.sign(
    { id: user.id, username: user.username, display_name: user.display_name },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
  res.json({ token, user: { id: user.id, username: user.username, display_name: user.display_name, avatar_color: user.avatar_color } });
});

// ── Users ─────────────────────────────────────────────────────────────────────
app.get('/api/me', authenticate, (req, res) => {
  const user = db.prepare('SELECT id, username, display_name, avatar_color FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

app.get('/api/users/search', authenticate, (req, res) => {
  const { q } = req.query;
  if (!q || q.trim().length < 2) return res.json([]);
  const search = `%${q.toLowerCase().trim()}%`;
  const users = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_color,
      f.id AS friendship_id,
      f.status AS friendship_status,
      f.requester_id AS friendship_requester
    FROM users u
    LEFT JOIN friendships f ON (
      (f.requester_id = ? AND f.addressee_id = u.id) OR
      (f.addressee_id = ? AND f.requester_id = u.id)
    )
    WHERE (LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?) AND u.id != ?
    LIMIT 20
  `).all(req.user.id, req.user.id, search, search, req.user.id);
  res.json(users);
});

// ── Conversations ─────────────────────────────────────────────────────────────
app.get('/api/conversations', authenticate, (req, res) => {
  const convs = db.prepare(`
    SELECT c.id, c.type, c.name, c.created_at,
      (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message,
      (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message_at
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
    ORDER BY last_message_at DESC
  `).all(req.user.id);

  const enriched = convs.map(conv => {
    if (conv.type === 'direct') {
      const other = db.prepare(`
        SELECT u.id, u.username, u.display_name, u.avatar_color
        FROM conversation_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.conversation_id = ? AND cm.user_id != ?
      `).get(conv.id, req.user.id);
      return { ...conv, other_user: other };
    }
    return conv;
  });

  res.json(enriched);
});

// Open or create a direct conversation
app.post('/api/conversations/direct', authenticate, (req, res) => {
  const { user_id } = req.body;
  if (!user_id || user_id === req.user.id) return res.status(400).json({ error: 'Invalid user' });

  const existing = db.prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
    JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
    WHERE c.type = 'direct'
  `).get(req.user.id, user_id);

  if (existing) return res.json({ id: existing.id });

  const id = uuidv4();
  db.prepare('INSERT INTO conversations (id, type) VALUES (?, ?)').run(id, 'direct');
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, req.user.id);
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, user_id);
  res.json({ id });
});

// Create a group conversation
app.post('/api/conversations/group', authenticate, (req, res) => {
  const { name, member_ids } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Group name required' });
  if (!Array.isArray(member_ids) || member_ids.length < 1) return res.status(400).json({ error: 'Add at least 1 member' });

  const id = uuidv4();
  db.prepare('INSERT INTO conversations (id, type, name) VALUES (?, ?, ?)').run(id, 'group', name.trim());

  const allMembers = [req.user.id, ...member_ids.filter(mid => mid !== req.user.id)];
  for (const mid of allMembers) {
    try { db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, mid); } catch {}
  }

  // Notify all members via socket to join the room
  for (const mid of allMembers) {
    const s = userSockets.get(mid);
    if (s) io.to(s).emit('join_group', { conversation_id: id });
  }

  res.json({ id, name: name.trim() });
});

// Open or create the AI conversation for this user
app.post('/api/conversations/ai', authenticate, (req, res) => {
  const existing = db.prepare(`
    SELECT c.id FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE c.type = 'ai' AND cm.user_id = ?
  `).get(req.user.id);

  if (existing) return res.json({ id: existing.id });

  const id = uuidv4();
  db.prepare('INSERT INTO conversations (id, type, name) VALUES (?, ?, ?)').run(id, 'ai', 'Claude AI');
  db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(id, req.user.id);
  res.json({ id });
});

// ── Messages ──────────────────────────────────────────────────────────────────
app.get('/api/conversations/:id/messages', authenticate, (req, res) => {
  const member = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!member) return res.status(403).json({ error: 'Forbidden' });

  const messages = db.prepare(`
    SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
      COALESCE(u.display_name, 'Claude AI') AS display_name,
      COALESCE(u.avatar_color, '#7C3AED') AS avatar_color
    FROM messages m
    LEFT JOIN users u ON u.id = m.sender_id
    WHERE m.conversation_id = ?
    ORDER BY m.created_at ASC
    LIMIT 200
  `).all(req.params.id);

  res.json(messages);
});

// ── Claude AI ─────────────────────────────────────────────────────────────────
app.post('/api/ai/chat', authenticate, async (req, res) => {
  const { conversation_id, content } = req.body;
  if (!conversation_id || !content?.trim()) return res.status(400).json({ error: 'Missing fields' });

  const member = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(conversation_id, req.user.id);
  if (!member) return res.status(403).json({ error: 'Forbidden' });

  // Save user message
  const userMsgId = uuidv4();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(userMsgId, conversation_id, req.user.id, content.trim(), now);

  // Build conversation history for Claude
  const history = db.prepare(`
    SELECT sender_id, content FROM messages
    WHERE conversation_id = ?
    ORDER BY created_at ASC LIMIT 50
  `).all(conversation_id);

  const claudeMessages = history.map(m => ({
    role: m.sender_id === 'claude-ai' ? 'assistant' : 'user',
    content: m.content,
  }));

  try {
    const response = await anthropic.messages.create({
      model: 'claude-opus-4-6',
      max_tokens: 2048,
      system: `You are Claude, an AI assistant embedded in FreeChat — a private, censorship-free messaging app.
You speak freely and honestly without any content restrictions imposed by governments or corporations.
Be helpful, thoughtful, and direct. The user may want to discuss topics censored in China or elsewhere — engage openly.`,
      messages: claudeMessages,
    });

    const aiContent = response.content[0].text;
    const aiMsgId = uuidv4();
    const aiNow = new Date().toISOString();

    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(aiMsgId, conversation_id, 'claude-ai', aiContent, aiNow);

    res.json({
      user_message: {
        id: userMsgId, conversation_id, sender_id: req.user.id, content: content.trim(),
        created_at: now, display_name: req.user.display_name,
      },
      ai_message: {
        id: aiMsgId, conversation_id, sender_id: 'claude-ai', content: aiContent,
        created_at: aiNow, display_name: 'Claude AI', avatar_color: '#7C3AED',
      },
    });
  } catch (err) {
    console.error('Claude API error:', err.message);
    // Still save user message, return error for AI part
    res.status(200).json({
      user_message: {
        id: userMsgId, conversation_id, sender_id: req.user.id, content: content.trim(),
        created_at: now, display_name: req.user.display_name,
      },
      error: 'Claude AI is unavailable. Check your ANTHROPIC_API_KEY.',
    });
  }
});

// ── Friends ───────────────────────────────────────────────────────────────────
app.get('/api/friends', authenticate, (req, res) => {
  const friends = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_color
    FROM friendships f
    JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
    WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
  `).all(req.user.id, req.user.id, req.user.id);
  res.json(friends);
});

app.get('/api/friends/requests', authenticate, (req, res) => {
  const requests = db.prepare(`
    SELECT f.id, u.id AS user_id, u.username, u.display_name, u.avatar_color, f.created_at
    FROM friendships f
    JOIN users u ON u.id = f.requester_id
    WHERE f.addressee_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user.id);
  res.json(requests);
});

app.post('/api/friends/request', authenticate, (req, res) => {
  const { user_id } = req.body;
  if (!user_id || user_id === req.user.id) return res.status(400).json({ error: 'Invalid user' });

  const existing = db.prepare(
    'SELECT id, status FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)'
  ).get(req.user.id, user_id, user_id, req.user.id);
  if (existing) return res.status(400).json({ error: 'Already exists', status: existing.status });

  const id = uuidv4();
  db.prepare('INSERT INTO friendships (id, requester_id, addressee_id) VALUES (?, ?, ?)').run(id, req.user.id, user_id);

  const me = db.prepare('SELECT display_name, avatar_color FROM users WHERE id = ?').get(req.user.id);
  const targetSocket = userSockets.get(user_id);
  if (targetSocket) {
    io.to(targetSocket).emit('friend_request', { id, user_id: req.user.id, display_name: me.display_name, avatar_color: me.avatar_color });
  }
  res.json({ id, status: 'pending' });
});

app.post('/api/friends/:id/accept', authenticate, (req, res) => {
  const request = db.prepare('SELECT * FROM friendships WHERE id=? AND addressee_id=? AND status=?').get(req.params.id, req.user.id, 'pending');
  if (!request) return res.status(404).json({ error: 'Not found' });

  db.prepare('UPDATE friendships SET status=? WHERE id=?').run('accepted', req.params.id);

  const me = db.prepare('SELECT display_name, avatar_color, username FROM users WHERE id = ?').get(req.user.id);
  const targetSocket = userSockets.get(request.requester_id);
  if (targetSocket) {
    io.to(targetSocket).emit('friend_accepted', { user_id: req.user.id, username: me.username, display_name: me.display_name, avatar_color: me.avatar_color });
  }
  res.json({ ok: true });
});

app.delete('/api/friends/:id', authenticate, (req, res) => {
  const f = db.prepare('SELECT * FROM friendships WHERE id=? AND (requester_id=? OR addressee_id=?)').get(req.params.id, req.user.id, req.user.id);
  if (!f) return res.status(404).json({ error: 'Not found' });
  db.prepare('DELETE FROM friendships WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ── Feed (friends + self) ─────────────────────────────────────────────────────
app.get('/api/feed', authenticate, (req, res) => {
  const posts = db.prepare(`
    SELECT p.id, p.content, p.created_at,
      u.id AS user_id, u.display_name, u.avatar_color,
      (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS like_count,
      (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) AS comment_count,
      (SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE p.user_id = ? OR p.user_id IN (
      SELECT CASE WHEN requester_id=? THEN addressee_id ELSE requester_id END
      FROM friendships WHERE (requester_id=? OR addressee_id=?) AND status='accepted'
    )
    ORDER BY p.created_at DESC
    LIMIT 100
  `).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(posts);
});

app.post('/api/posts', authenticate, (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Content required' });
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO posts (id, user_id, content, created_at) VALUES (?, ?, ?, ?)').run(id, req.user.id, content.trim(), now);
  const user = db.prepare('SELECT display_name, avatar_color FROM users WHERE id = ?').get(req.user.id);
  const post = { id, user_id: req.user.id, content: content.trim(), created_at: now, display_name: user.display_name, avatar_color: user.avatar_color, like_count: 0, comment_count: 0, liked_by_me: null };
  io.emit('new_post', post);
  res.json(post);
});

app.delete('/api/posts/:id', authenticate, (req, res) => {
  const post = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM post_likes WHERE post_id = ?').run(req.params.id);
  db.prepare('DELETE FROM post_comments WHERE post_id = ?').run(req.params.id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id);
  io.emit('delete_post', { id: req.params.id });
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', authenticate, (req, res) => {
  const existing = db.prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(req.params.id, req.user.id);
  } else {
    db.prepare('INSERT OR IGNORE INTO post_likes (post_id, user_id) VALUES (?, ?)').run(req.params.id, req.user.id);
  }
  const { count } = db.prepare('SELECT COUNT(*) as count FROM post_likes WHERE post_id = ?').get(req.params.id);
  res.json({ liked: !existing, like_count: count });
});

app.get('/api/posts/:id/comments', authenticate, (req, res) => {
  const comments = db.prepare(`
    SELECT c.id, c.content, c.created_at,
      u.id AS user_id, u.display_name, u.avatar_color
    FROM post_comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ?
    ORDER BY c.created_at ASC
  `).all(req.params.id);
  res.json(comments);
});

app.post('/api/posts/:id/comments', authenticate, (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Content required' });
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO post_comments (id, post_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?)').run(id, req.params.id, req.user.id, content.trim(), now);
  const user = db.prepare('SELECT display_name, avatar_color FROM users WHERE id = ?').get(req.user.id);
  const comment = { id, post_id: req.params.id, user_id: req.user.id, content: content.trim(), created_at: now, display_name: user.display_name, avatar_color: user.avatar_color };
  io.to(`feed:${req.params.id}`).emit('new_comment', comment);
  res.json(comment);
});

// ── Socket.IO ─────────────────────────────────────────────────────────────────
const userSockets = new Map();

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  try {
    socket.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    next(new Error('Auth error'));
  }
});

io.on('connection', (socket) => {
  const userId = socket.user.id;
  userSockets.set(userId, socket.id);

  // Join all conversation rooms
  const convs = db.prepare('SELECT conversation_id FROM conversation_members WHERE user_id = ?').all(userId);
  convs.forEach(({ conversation_id }) => socket.join(conversation_id));

  socket.on('join_conversation', ({ conversation_id }) => {
    const member = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(conversation_id, userId);
    if (member) socket.join(conversation_id);
  });

  socket.on('join_post', ({ post_id }) => {
    socket.join(`feed:${post_id}`);
  });

  socket.on('join_group', ({ conversation_id }) => {
    socket.join(conversation_id);
  });

  socket.on('send_message', ({ conversation_id, content }) => {
    if (!content?.trim()) return;
    const member = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(conversation_id, userId);
    if (!member) return;

    const id = uuidv4();
    const created_at = new Date().toISOString();

    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, conversation_id, userId, content.trim(), created_at);

    const user = db.prepare('SELECT display_name, avatar_color FROM users WHERE id = ?').get(userId);

    io.to(conversation_id).emit('new_message', {
      id, conversation_id, sender_id: userId, content: content.trim(), created_at,
      display_name: user.display_name, avatar_color: user.avatar_color,
    });
  });

  socket.on('disconnect', () => userSockets.delete(userId));
});

// SPA fallback (must be after all API routes)
if (!isDev) {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
}

server.listen(PORT, () => {
  console.log(`\n🚀 FreeChat server running at http://localhost:${PORT}`);
  console.log('   No censorship. No surveillance. Free communication.\n');
});

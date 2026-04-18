import { useState, useEffect, useCallback } from 'react';
import { useAuth, useApi } from '../contexts/AuthContext';
import { getSocket } from '../socket';

// ─── Icons ────────────────────────────────────────────────────────────────────
const ChatIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
  </svg>
);

const ContactsIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
    <circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
    <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
);

const DiscoverIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/>
    <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>
  </svg>
);

const SendIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"/>
    <polygon points="22 2 15 22 11 13 2 9 22 2"/>
  </svg>
);

// ─── Avatar ───────────────────────────────────────────────────────────────────
function Avatar({ name, color, size = 42 }) {
  return (
    <div className="avatar" style={{ background: color || '#07C160', width: size, height: size, minWidth: size, fontSize: size * 0.38 }}>
      {(name || '?')[0]}
    </div>
  );
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

// ─── Chats Tab ────────────────────────────────────────────────────────────────
function ChatsTab({ selectedConvId, onSelectConversation, conversations, onConversationsChange, api, user }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [friends, setFriends] = useState([]);
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (searchQuery.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const { data } = await api.get(`/users/search?q=${encodeURIComponent(searchQuery)}`);
        setSearchResults(data);
      } catch { setSearchResults([]); }
      finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const openDirectChat = async (targetUser) => {
    const { data } = await api.post('/conversations/direct', { user_id: targetUser.id });
    onConversationsChange();
    onSelectConversation(data.id, { type: 'direct', other_user: targetUser });
    setSearchQuery('');
    setSearchResults([]);
  };

  const openAiChat = async () => {
    const { data } = await api.post('/conversations/ai');
    onConversationsChange();
    onSelectConversation(data.id, { type: 'ai', name: 'Claude AI' });
  };

  const openGroupForm = async () => {
    const { data } = await api.get('/friends');
    setFriends(data);
    setShowNewGroup(true);
  };

  const createGroup = async () => {
    if (!groupName.trim() || selectedMembers.length === 0 || creating) return;
    setCreating(true);
    try {
      const { data } = await api.post('/conversations/group', { name: groupName.trim(), member_ids: selectedMembers });
      onConversationsChange();
      onSelectConversation(data.id, { type: 'group', name: data.name });
      setShowNewGroup(false);
      setGroupName('');
      setSelectedMembers([]);
    } finally { setCreating(false); }
  };

  const toggleMember = (id) => setSelectedMembers(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  );

  const getConvDisplayName = (conv) => {
    if (conv.type === 'ai') return 'Claude AI';
    if (conv.type === 'direct' && conv.other_user) return conv.other_user.display_name;
    return conv.name || 'Group Chat';
  };

  const getConvColor = (conv) => {
    if (conv.type === 'ai') return '#7C3AED';
    if (conv.type === 'direct' && conv.other_user) return conv.other_user.avatar_color;
    return '#FF9500';
  };

  return (
    <>
      <div style={{ padding: '0 12px 8px' }}>
        <input className="search-input" type="text" placeholder="Search users…"
          value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
      </div>

      {searchQuery.length >= 2 && (
        <div className="search-results">
          {searching && <div style={{ padding: '10px 12px', color: '#AAAAAA', fontSize: 13 }}>Searching…</div>}
          {!searching && searchResults.length === 0 && <div style={{ padding: '10px 12px', color: '#AAAAAA', fontSize: 13 }}>No users found</div>}
          {searchResults.map(u => (
            <div className="search-result-item" key={u.id}>
              <Avatar name={u.display_name} color={u.avatar_color} size={32} />
              <div>
                <div className="search-result-name">{u.display_name}</div>
                <div className="search-result-username">@{u.username}</div>
              </div>
              <button className="chat-btn" onClick={() => openDirectChat(u)}>Chat</button>
            </div>
          ))}
        </div>
      )}

      {showNewGroup && (
        <div className="new-group-form">
          <div className="new-group-title">New Group Chat</div>
          <input className="group-name-input" placeholder="Group name…"
            value={groupName} onChange={e => setGroupName(e.target.value)} />
          <div className="new-group-label">Select members</div>
          {friends.length === 0
            ? <div style={{ fontSize: 12, color: '#AAAAAA', padding: '4px 0 8px' }}>Add friends first to create a group.</div>
            : friends.map(f => (
              <div key={f.id} className="member-row" onClick={() => toggleMember(f.id)}>
                <input type="checkbox" readOnly checked={selectedMembers.includes(f.id)} />
                <Avatar name={f.display_name} color={f.avatar_color} size={26} />
                <span style={{ fontSize: 13, color: '#333', fontWeight: 500 }}>{f.display_name}</span>
              </div>
            ))
          }
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="group-create-btn" onClick={createGroup}
              disabled={!groupName.trim() || selectedMembers.length === 0 || creating}>
              {creating ? 'Creating…' : 'Create'}
            </button>
            <button className="group-cancel-btn" onClick={() => { setShowNewGroup(false); setGroupName(''); setSelectedMembers([]); }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="sidebar-list">
        {/* AI Assistant */}
        <div className="sidebar-section-label">AI Assistant</div>
        <div
          className={`conv-item ${conversations.find(c => c.type === 'ai')?.id === selectedConvId ? 'active' : ''}`}
          onClick={openAiChat}
        >
          <div className="avatar" style={{ background: 'linear-gradient(135deg,#7C3AED,#4F46E5)', width: 42, height: 42, minWidth: 42, fontSize: 16, borderRadius: 10 }}>✨</div>
          <div className="conv-info">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="conv-name">Claude AI</span>
              <span className="ai-badge">AI</span>
            </div>
            <div className="conv-preview">Ask anything — no filters</div>
          </div>
        </div>

        <div className="divider" style={{ margin: '6px 0' }} />

        {/* Chats header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingRight: 12 }}>
          <div className="sidebar-section-label" style={{ padding: '8px 14px 4px' }}>Chats</div>
          <button className="new-group-btn" onClick={openGroupForm}>+ Group</button>
        </div>

        {conversations.filter(c => c.type !== 'ai').map(conv => (
          <div key={conv.id} className={`conv-item ${selectedConvId === conv.id ? 'active' : ''}`}
            onClick={() => onSelectConversation(conv.id, conv)}>
            <Avatar name={getConvDisplayName(conv)} color={getConvColor(conv)} />
            <div className="conv-info">
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span className="conv-name">{getConvDisplayName(conv)}</span>
                {conv.type === 'group' && <span className="group-badge">Group</span>}
              </div>
              {conv.last_message && (
                <div className="conv-preview">{conv.last_message.length > 34 ? conv.last_message.slice(0, 34) + '…' : conv.last_message}</div>
              )}
            </div>
            {conv.last_message_at && (
              <div style={{ fontSize: 11, color: '#C0C0C0', flexShrink: 0, fontWeight: 400 }}>{timeAgo(conv.last_message_at)}</div>
            )}
          </div>
        ))}

        {conversations.length === 0 && (
          <div style={{ padding: '20px 14px', color: '#C0C0C0', fontSize: 13, textAlign: 'center', lineHeight: 1.6 }}>
            Search for a username above<br />to start chatting
          </div>
        )}
      </div>
    </>
  );
}

// ─── Friends Tab ──────────────────────────────────────────────────────────────
function FriendsTab({ onSelectConversation, onConversationsChange, api, token, user, onRequestsLoaded }) {
  const [requests, setRequests] = useState([]);
  const [friends, setFriends] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [{ data: reqs }, { data: frs }] = await Promise.all([
        api.get('/friends/requests'),
        api.get('/friends'),
      ]);
      setRequests(reqs);
      setFriends(frs);
      onRequestsLoaded(reqs.length);
    } catch {}
  }, [api]);

  useEffect(() => { loadAll(); }, []);

  useEffect(() => {
    const socket = getSocket(token);
    const onReq = (data) => { setRequests(prev => [data, ...prev]); onRequestsLoaded(requests.length + 1); };
    const onAccepted = (data) => setFriends(prev => [...prev, data]);
    socket.on('friend_request', onReq);
    socket.on('friend_accepted', onAccepted);
    return () => { socket.off('friend_request', onReq); socket.off('friend_accepted', onAccepted); };
  }, [token, requests.length]);

  useEffect(() => {
    if (searchQuery.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const { data } = await api.get(`/users/search?q=${encodeURIComponent(searchQuery)}`);
        setSearchResults(data);
      } catch { setSearchResults([]); }
      finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const sendRequest = async (u) => {
    try {
      await api.post('/friends/request', { user_id: u.id });
      setSearchResults(prev => prev.map(r => r.id === u.id
        ? { ...r, friendship_status: 'pending', friendship_requester: user.id }
        : r));
    } catch {}
  };

  const accept = async (req) => {
    await api.post(`/friends/${req.id}/accept`);
    setRequests(prev => prev.filter(r => r.id !== req.id));
    setFriends(prev => [...prev, { id: req.user_id, username: req.username, display_name: req.display_name, avatar_color: req.avatar_color }]);
    onRequestsLoaded(requests.length - 1);
  };

  const decline = async (reqId) => {
    await api.delete(`/friends/${reqId}`);
    setRequests(prev => prev.filter(r => r.id !== reqId));
    onRequestsLoaded(requests.length - 1);
  };

  const openChat = async (friend) => {
    const { data } = await api.post('/conversations/direct', { user_id: friend.id });
    onConversationsChange();
    onSelectConversation(data.id, { type: 'direct', other_user: friend });
  };

  const getFriendBtn = (u) => {
    if (!u.friendship_status) return { label: 'Add Friend', disabled: false };
    if (u.friendship_status === 'accepted') return { label: 'Friends', disabled: true };
    if (u.friendship_status === 'pending' && u.friendship_requester === user.id) return { label: 'Pending', disabled: true };
    if (u.friendship_status === 'pending' && u.friendship_requester !== user.id) return { label: 'Accept', disabled: false };
    return { label: 'Add Friend', disabled: false };
  };

  const handleFriendBtn = async (u) => {
    const { label } = getFriendBtn(u);
    if (label === 'Add Friend') await sendRequest(u);
    if (label === 'Accept') {
      const found = requests.find(r => r.user_id === u.id);
      if (found) await accept(found);
    }
  };

  return (
    <div className="sidebar-list" style={{ overflowY: 'auto' }}>
      <div style={{ padding: '8px 12px 6px' }}>
        <input className="search-input" type="text" placeholder="Search people to add…"
          value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
      </div>

      {searchQuery.length >= 2 && (
        <div className="search-results">
          {searching && <div style={{ padding: '10px 12px', color: '#AAAAAA', fontSize: 13 }}>Searching…</div>}
          {!searching && searchResults.length === 0 && <div style={{ padding: '10px 12px', color: '#AAAAAA', fontSize: 13 }}>No users found</div>}
          {searchResults.map(u => {
            const { label, disabled } = getFriendBtn(u);
            return (
              <div className="search-result-item" key={u.id}>
                <Avatar name={u.display_name} color={u.avatar_color} size={32} />
                <div>
                  <div className="search-result-name">{u.display_name}</div>
                  <div className="search-result-username">@{u.username}</div>
                </div>
                <button
                  className={`friend-add-btn ${label === 'Friends' ? 'is-friends' : label === 'Pending' ? 'is-pending' : ''}`}
                  disabled={disabled} onClick={() => !disabled && handleFriendBtn(u)}>
                  {label}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {requests.length > 0 && (
        <>
          <div className="sidebar-section-label" style={{ color: '#FF5252' }}>Requests ({requests.length})</div>
          {requests.map(r => (
            <div key={r.id} className="request-item">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Avatar name={r.display_name} color={r.avatar_color} size={36} />
                <div>
                  <div className="conv-name">{r.display_name}</div>
                  <div className="conv-preview">sent you a friend request</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <button className="accept-btn" onClick={() => accept(r)}>Accept</button>
                <button className="decline-btn" onClick={() => decline(r.id)}>Decline</button>
              </div>
            </div>
          ))}
          <div className="divider" style={{ margin: '4px 0' }} />
        </>
      )}

      <div className="sidebar-section-label">Friends ({friends.length})</div>
      {friends.length === 0 && (
        <div style={{ padding: '16px 14px', color: '#C0C0C0', fontSize: 13, textAlign: 'center', lineHeight: 1.6 }}>
          Search for people above<br />to add friends
        </div>
      )}
      {friends.map(f => (
        <div key={f.id} className="conv-item">
          <Avatar name={f.display_name} color={f.avatar_color} />
          <div className="conv-info">
            <div className="conv-name">{f.display_name}</div>
            <div className="conv-preview">@{f.username}</div>
          </div>
          <button className="chat-btn" onClick={() => openChat(f)}>Chat</button>
        </div>
      ))}
    </div>
  );
}

// ─── Sidebar (Rail + Panel) ───────────────────────────────────────────────────
export default function Sidebar({ view, onViewChange, selectedConvId, onSelectConversation, conversations, onConversationsChange }) {
  const { user, logout, token } = useAuth();
  const api = useApi();
  const [requestBadge, setRequestBadge] = useState(0);

  useEffect(() => {
    const socket = getSocket(token);
    const handler = () => setRequestBadge(n => n + 1);
    socket.on('friend_request', handler);
    return () => socket.off('friend_request', handler);
  }, [token]);

  const handleViewFriends = () => {
    setRequestBadge(0);
    onViewChange('friends');
  };

  const panelTitle = view === 'chat' ? 'Chats' : view === 'friends' ? 'Contacts' : 'Discover';

  return (
    <>
      {/* ── Icon Rail ── */}
      <div className="nav-rail">
        <div className="nav-rail-logo">💬</div>

        <div className="nav-rail-top">
          <button
            className={`nav-rail-btn ${view === 'chat' ? 'active' : ''}`}
            onClick={() => onViewChange('chat')}
            title="Chats"
          >
            <ChatIcon />
          </button>

          <button
            className={`nav-rail-btn ${view === 'friends' ? 'active' : ''}`}
            onClick={handleViewFriends}
            title="Contacts"
          >
            <ContactsIcon />
            {requestBadge > 0 && <span className="nav-rail-badge">{requestBadge}</span>}
          </button>

          <button
            className={`nav-rail-btn ${view === 'feed' ? 'active' : ''}`}
            onClick={() => onViewChange('feed')}
            title="Discover"
          >
            <DiscoverIcon />
          </button>
        </div>

        <div className="nav-rail-bottom">
          <button
            className="nav-rail-avatar-btn"
            onClick={logout}
            title="Sign out"
          >
            <Avatar name={user?.display_name} color={user?.avatar_color} size={36} />
            <span className="nav-rail-avatar-tooltip">Sign out</span>
          </button>
        </div>
      </div>

      {/* ── Side Panel ── */}
      <div className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-title">{panelTitle}</div>
        </div>

        {view === 'chat' && (
          <ChatsTab
            selectedConvId={selectedConvId}
            onSelectConversation={onSelectConversation}
            conversations={conversations}
            onConversationsChange={onConversationsChange}
            api={api}
            user={user}
          />
        )}

        {view === 'friends' && (
          <FriendsTab
            onSelectConversation={onSelectConversation}
            onConversationsChange={onConversationsChange}
            api={api}
            token={token}
            user={user}
            onRequestsLoaded={setRequestBadge}
          />
        )}

        {view === 'feed' && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#C0C0C0', fontSize: 13 }}>
            Viewing feed →
          </div>
        )}
      </div>
    </>
  );
}

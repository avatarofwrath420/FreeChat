import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth, useApi } from '../contexts/AuthContext';
import { getSocket } from '../socket';

function Avatar({ name, color, size = 34 }) {
  return (
    <div
      className="msg-avatar"
      style={{ background: color || '#888', width: size, height: size, minWidth: size, fontSize: size * 0.38 }}
    >
      {(name || '?')[0]}
    </div>
  );
}

function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ChatWindow({ conversationId, convInfo }) {
  const { user, token } = useAuth();
  const api = useApi();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [aiTyping, setAiTyping] = useState(false);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const isAiConv = convInfo?.type === 'ai';

  const getDisplayName = () => {
    if (isAiConv) return 'Claude AI';
    if (convInfo?.other_user) return convInfo.other_user.display_name;
    return convInfo?.name || 'Chat';
  };

  const getHeaderColor = () => {
    if (isAiConv) return '#7C3AED';
    return convInfo?.other_user?.avatar_color || '#07C160';
  };

  // Load message history
  useEffect(() => {
    if (!conversationId) return;
    setMessages([]);
    setInput('');

    const fetchMessages = async () => {
      setLoading(true);
      try {
        const { data } = await api.get(`/conversations/${conversationId}/messages`);
        setMessages(data);
      } catch (err) {
        console.error('Failed to load messages', err);
      } finally {
        setLoading(false);
      }
    };

    fetchMessages();
  }, [conversationId]);

  // Socket.io for real-time (direct chats only)
  useEffect(() => {
    if (!conversationId || isAiConv) return;
    const socket = getSocket(token);

    socket.emit('join_conversation', { conversation_id: conversationId });

    const handler = (msg) => {
      if (msg.conversation_id === conversationId) {
        setMessages(prev => {
          // Avoid duplicates from own messages echoed back
          if (prev.some(m => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      }
    };

    socket.on('new_message', handler);
    return () => socket.off('new_message', handler);
  }, [conversationId, isAiConv, token]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, aiTyping]);

  const sendMessage = useCallback(async () => {
    const content = input.trim();
    if (!content || !conversationId) return;
    setInput('');

    if (isAiConv) {
      // Optimistically add user message
      const tempUserMsg = {
        id: `temp-${Date.now()}`,
        conversation_id: conversationId,
        sender_id: user.id,
        content,
        created_at: new Date().toISOString(),
        display_name: user.display_name,
        avatar_color: user.avatar_color,
      };
      setMessages(prev => [...prev, tempUserMsg]);
      setAiTyping(true);

      try {
        const { data } = await api.post('/ai/chat', { conversation_id: conversationId, content });
        // Replace temp message with real one and add AI response
        setMessages(prev => {
          const filtered = prev.filter(m => m.id !== tempUserMsg.id);
          const newMsgs = [data.user_message, ...(data.ai_message ? [data.ai_message] : [])];
          return [...filtered, ...newMsgs];
        });
        if (data.error) {
          setMessages(prev => [...prev, {
            id: `err-${Date.now()}`,
            conversation_id: conversationId,
            sender_id: 'claude-ai',
            content: `⚠️ ${data.error}`,
            created_at: new Date().toISOString(),
            display_name: 'Claude AI',
            avatar_color: '#7C3AED',
          }]);
        }
      } catch (err) {
        console.error('AI chat error', err);
        setMessages(prev => [...prev, {
          id: `err-${Date.now()}`,
          conversation_id: conversationId,
          sender_id: 'claude-ai',
          content: '⚠️ Failed to reach AI. Check server logs.',
          created_at: new Date().toISOString(),
          display_name: 'Claude AI',
          avatar_color: '#7C3AED',
        }]);
      } finally {
        setAiTyping(false);
      }
    } else {
      // Real-time socket message
      const socket = getSocket(token);
      socket.emit('send_message', { conversation_id: conversationId, content });
    }
  }, [input, conversationId, isAiConv, user, api, token]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  if (!conversationId) {
    return (
      <div className="empty-state">
        <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#CCCCCC" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
        <div className="empty-state-title">FreeChat</div>
        <div className="empty-state-sub">
          Select a conversation or open Claude AI to start chatting.
        </div>
      </div>
    );
  }

  return (
    <div className="chat-window">
      {/* Header */}
      <div className="chat-header">
        <div
          className="msg-avatar"
          style={{
            background: isAiConv ? 'linear-gradient(135deg,#7C3AED,#4F46E5)' : getHeaderColor(),
            width: 34, height: 34, minWidth: 34, fontSize: 14, borderRadius: 6,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#fff',
          }}
        >
          {isAiConv ? '✨' : getDisplayName()[0]}
        </div>
        <span className="chat-header-name">{getDisplayName()}</span>
        {isAiConv && (
          <>
            <span className="ai-badge">claude-opus-4-6</span>
            <span className="chat-header-sub">No content filtering</span>
          </>
        )}
        {!isAiConv && convInfo?.type === 'group' && (
          <span className="chat-header-sub">Group chat</span>
        )}
        {!isAiConv && convInfo?.other_user && (
          <span className="chat-header-sub">@{convInfo.other_user.username}</span>
        )}
      </div>

      {/* Messages */}
      <div className="messages-area">
        {loading && (
          <div style={{ textAlign: 'center', color: '#aaa', fontSize: 13, paddingTop: 20 }}>
            Loading messages…
          </div>
        )}

        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', color: '#aaa', fontSize: 13, paddingTop: 40 }}>
            {isAiConv
              ? 'Say hello to Claude! Ask anything — truly anything.'
              : 'No messages yet. Say hi!'
            }
          </div>
        )}

        {messages.map((msg) => {
          const isOwn = msg.sender_id === user.id;
          const isAiMsg = msg.sender_id === 'claude-ai';
          return (
            <div key={msg.id} className={`message-row ${isOwn ? 'own' : 'other'}`}>
              {!isOwn && (
                <Avatar
                  name={isAiMsg ? '✨' : msg.display_name}
                  color={isAiMsg ? '#7C3AED' : msg.avatar_color}
                />
              )}
              <div className="msg-content">
                {!isOwn && (
                  <div className="msg-name">
                    {isAiMsg ? 'Claude AI' : msg.display_name}
                  </div>
                )}
                <div className={`bubble ${isOwn ? 'own' : isAiMsg ? 'ai' : 'other'}`}>
                  {msg.content}
                </div>
                <div className="msg-time">{formatTime(msg.created_at)}</div>
              </div>
            </div>
          );
        })}

        {/* AI typing indicator */}
        {aiTyping && (
          <div className="message-row other">
            <Avatar name="✨" color="#7C3AED" />
            <div className="msg-content">
              <div className="msg-name">Claude AI</div>
              <div className="typing-indicator">
                <div className="typing-dot" />
                <div className="typing-dot" />
                <div className="typing-dot" />
              </div>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="input-area">
        <div className="input-toolbar">
          <button className="input-tool-btn" title="Emoji" tabIndex={-1}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>
            </svg>
          </button>
          <button className="input-tool-btn" title="Attach file" tabIndex={-1}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
            </svg>
          </button>
          <button className="input-tool-btn" title="Voice message" tabIndex={-1}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>
            </svg>
          </button>
        </div>
        <div className="input-row">
          <textarea
            ref={inputRef}
            className="message-input"
            placeholder={isAiConv ? 'Ask Claude anything…' : 'Type a message…'}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            style={{ height: Math.min(120, Math.max(42, input.split('\n').length * 22)) }}
          />
          <button
            className="send-btn"
            onClick={sendMessage}
            disabled={!input.trim() || aiTyping}
            title="Send (Enter)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"/>
              <polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

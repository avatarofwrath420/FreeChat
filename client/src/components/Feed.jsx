import { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth, useApi } from '../contexts/AuthContext';
import { getSocket } from '../socket';

function Avatar({ name, color, size = 38 }) {
  return (
    <div
      className="avatar"
      style={{ background: color || '#07C160', width: size, height: size, minWidth: size, fontSize: size * 0.38, borderRadius: 8 }}
    >
      {(name || '?')[0]}
    </div>
  );
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function CommentSection({ postId, commentCount, token }) {
  const api = useApi();
  const { user } = useAuth();
  const [comments, setComments] = useState(null); // null = not loaded
  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef(null);

  const load = useCallback(async () => {
    const { data } = await api.get(`/posts/${postId}/comments`);
    setComments(data);
  }, [api, postId]);

  const commentsOpen = comments !== null;
  useEffect(() => {
    if (!commentsOpen) return;
    // Join socket room for live comments
    const socket = getSocket(token);
    socket.emit('join_post', { post_id: postId });
    const handler = (comment) => {
      if (comment.post_id === postId) {
        setComments(prev => prev ? [...prev, comment] : [comment]);
      }
    };
    socket.on('new_comment', handler);
    return () => socket.off('new_comment', handler);
  }, [commentsOpen, postId, token]);

  const toggle = () => {
    if (comments === null) {
      load();
    } else {
      setComments(null);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!input.trim() || submitting) return;
    setSubmitting(true);
    try {
      const { data } = await api.post(`/posts/${postId}/comments`, { content: input.trim() });
      setComments(prev => prev ? [...prev, data] : [data]);
      setInput('');
    } finally {
      setSubmitting(false);
    }
  };

  const count = comments !== null ? comments.length : commentCount;

  return (
    <div className="post-comments-wrap">
      <button className="post-action-btn" onClick={toggle}>
        <span className="post-action-icon">💬</span>
        {count} {count === 1 ? 'comment' : 'comments'}
      </button>

      {comments !== null && (
        <div className="comments-section">
          {comments.length === 0 && (
            <div className="no-comments">No comments yet. Be first!</div>
          )}
          {comments.map(c => (
            <div key={c.id} className="comment-row">
              <Avatar name={c.display_name} color={c.avatar_color} size={26} />
              <div className="comment-body">
                <span className="comment-author">{c.display_name}</span>
                <span className="comment-text">{c.content}</span>
                <span className="comment-time">{timeAgo(c.created_at)}</span>
              </div>
            </div>
          ))}
          <form className="comment-form" onSubmit={submit}>
            <input
              ref={inputRef}
              className="comment-input"
              placeholder="Write a comment…"
              value={input}
              onChange={e => setInput(e.target.value)}
              disabled={submitting}
            />
            <button className="comment-submit" disabled={!input.trim() || submitting}>Post</button>
          </form>
        </div>
      )}
    </div>
  );
}

function PostCard({ post, onLike, onDelete, currentUserId, token }) {
  const isOwn = post.user_id === currentUserId;

  return (
    <div className="post-card">
      <div className="post-header">
        <Avatar name={post.display_name} color={post.avatar_color} />
        <div className="post-meta">
          <span className="post-author">{post.display_name}</span>
          <span className="post-time">{timeAgo(post.created_at)}</span>
        </div>
        {isOwn && (
          <button className="post-delete-btn" onClick={() => onDelete(post.id)} title="Delete post">✕</button>
        )}
      </div>
      <div className="post-content">{post.content}</div>
      <div className="post-actions">
        <button
          className={`post-action-btn like-btn ${post.liked_by_me ? 'liked' : ''}`}
          onClick={() => onLike(post.id)}
        >
          <span className="post-action-icon">{post.liked_by_me ? '❤️' : '🤍'}</span>
          {post.like_count} {post.like_count === 1 ? 'like' : 'likes'}
        </button>
        <CommentSection postId={post.id} commentCount={post.comment_count} token={token} />
      </div>
    </div>
  );
}

export default function Feed() {
  const { user, token } = useAuth();
  const api = useApi();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [compose, setCompose] = useState('');
  const [posting, setPosting] = useState(false);

  const fetchFeed = useCallback(async () => {
    try {
      const { data } = await api.get('/feed');
      setPosts(data);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    fetchFeed();
  }, []);

  // Real-time: new posts and deletions
  useEffect(() => {
    const socket = getSocket(token);
    const onNew = (post) => setPosts(prev => [post, ...prev]);
    const onDelete = ({ id }) => setPosts(prev => prev.filter(p => p.id !== id));
    socket.on('new_post', onNew);
    socket.on('delete_post', onDelete);
    return () => {
      socket.off('new_post', onNew);
      socket.off('delete_post', onDelete);
    };
  }, [token]);

  const handlePost = async (e) => {
    e.preventDefault();
    if (!compose.trim() || posting) return;
    setPosting(true);
    try {
      await api.post('/posts', { content: compose.trim() });
      setCompose('');
    } finally {
      setPosting(false);
    }
  };

  const handleLike = async (postId) => {
    const { data } = await api.post(`/posts/${postId}/like`);
    setPosts(prev => prev.map(p =>
      p.id === postId ? { ...p, like_count: data.like_count, liked_by_me: data.liked ? 1 : null } : p
    ));
  };

  const handleDelete = async (postId) => {
    await api.delete(`/posts/${postId}`);
    // socket will update state
  };

  return (
    <div className="feed-container">
      <div className="feed-header">
        <span className="feed-title">Feed</span>
        <span className="feed-sub">Public posts from everyone</span>
      </div>

      {/* Compose */}
      <form className="compose-box" onSubmit={handlePost}>
        <Avatar name={user?.display_name} color={user?.avatar_color} size={38} />
        <div className="compose-right">
          <textarea
            className="compose-input"
            placeholder="What's on your mind?"
            value={compose}
            onChange={e => setCompose(e.target.value)}
            rows={2}
            disabled={posting}
          />
          <div className="compose-footer">
            <span className="compose-count">{compose.length}/500</span>
            <button className="compose-submit" disabled={!compose.trim() || posting || compose.length > 500}>
              {posting ? 'Posting…' : 'Post'}
            </button>
          </div>
        </div>
      </form>

      {/* Posts */}
      <div className="feed-list">
        {loading && <div className="feed-loading">Loading feed…</div>}
        {!loading && posts.length === 0 && (
          <div className="feed-empty">No posts yet. Be the first to share something!</div>
        )}
        {posts.map(post => (
          <PostCard
            key={post.id}
            post={post}
            onLike={handleLike}
            onDelete={handleDelete}
            currentUserId={user?.id}
            token={token}
          />
        ))}
      </div>
    </div>
  );
}

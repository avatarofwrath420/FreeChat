import { useState, useEffect, useCallback } from 'react';
import { useAuth, useApi } from '../contexts/AuthContext';
import { getSocket, disconnectSocket } from '../socket';
import Sidebar from './Sidebar';
import ChatWindow from './ChatWindow';
import Feed from './Feed';

export default function Layout() {
  const { token } = useAuth();
  const api = useApi();
  const [view, setView] = useState('chat'); // 'chat' | 'friends' | 'feed'
  const [conversations, setConversations] = useState([]);
  const [selectedConvId, setSelectedConvId] = useState(null);
  const [selectedConvInfo, setSelectedConvInfo] = useState(null);

  const fetchConversations = useCallback(async () => {
    try {
      const { data } = await api.get('/conversations');
      setConversations(data);
    } catch (err) {
      console.error('Failed to fetch conversations', err);
    }
  }, [api]);

  useEffect(() => {
    fetchConversations();
  }, []);

  // Initialize socket and refresh conv list on new messages or group joins
  useEffect(() => {
    const socket = getSocket(token);
    const onMessage = () => fetchConversations();
    const onJoinGroup = ({ conversation_id }) => {
      socket.emit('join_conversation', { conversation_id });
      fetchConversations();
    };
    socket.on('new_message', onMessage);
    socket.on('join_group', onJoinGroup);
    return () => {
      socket.off('new_message', onMessage);
      socket.off('join_group', onJoinGroup);
    };
  }, [token, fetchConversations]);

  const handleSelectConversation = useCallback((id, info) => {
    setSelectedConvId(id);
    setSelectedConvInfo(info || null);
    setView('chat');
    if (!info) {
      const found = conversations.find(c => c.id === id);
      if (found) setSelectedConvInfo(found);
    }
  }, [conversations]);

  return (
    <div className="app-layout">
      <Sidebar
        view={view}
        onViewChange={setView}
        selectedConvId={selectedConvId}
        onSelectConversation={handleSelectConversation}
        conversations={conversations}
        onConversationsChange={fetchConversations}
      />
      {view === 'feed' ? (
        <Feed />
      ) : (
        <ChatWindow
          conversationId={selectedConvId}
          convInfo={selectedConvInfo}
        />
      )}
    </div>
  );
}

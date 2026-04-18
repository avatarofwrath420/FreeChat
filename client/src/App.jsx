import { useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Login from './components/Login';
import Register from './components/Register';
import Layout from './components/Layout';

function AppInner() {
  const { user } = useAuth();
  const [view, setView] = useState('login');

  if (user) return <Layout />;

  if (view === 'register') {
    return <Register onSwitchToLogin={() => setView('login')} />;
  }
  return <Login onSwitchToRegister={() => setView('register')} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppInner />
    </AuthProvider>
  );
}

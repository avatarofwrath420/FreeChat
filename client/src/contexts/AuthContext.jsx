import { createContext, useContext, useState, useCallback } from 'react';
import axios from 'axios';

const AuthContext = createContext(null);

const API = axios.create({ baseURL: '/api' });

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('freechat_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => localStorage.getItem('freechat_token') || null);

  const login = useCallback(async (username, password) => {
    const { data } = await API.post('/login', { username, password });
    localStorage.setItem('freechat_token', data.token);
    localStorage.setItem('freechat_user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data;
  }, []);

  const register = useCallback(async (username, display_name, password) => {
    const { data } = await API.post('/register', { username, display_name, password });
    localStorage.setItem('freechat_token', data.token);
    localStorage.setItem('freechat_user', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('freechat_token');
    localStorage.removeItem('freechat_user');
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

// Authenticated axios instance factory
export const useApi = () => {
  const { token } = useAuth();
  return axios.create({
    baseURL: '/api',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
};

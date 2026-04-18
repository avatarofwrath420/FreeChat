import { io } from 'socket.io-client';

let socket = null;

const SERVER_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin;

export function getSocket(token) {
  if (!socket || socket.disconnected) {
    socket = io(SERVER_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
  }
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

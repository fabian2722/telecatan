import { io, Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

export function connectTelecatanSocket(idToken: string): Socket {
  if (socketInstance) {
    socketInstance.auth = { token: idToken };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  socketInstance = io({
    auth: { token: idToken },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });

  return socketInstance;
}

export function disconnectTelecatanSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

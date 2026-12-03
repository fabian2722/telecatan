# Telecatan — Arquitectura y Guía de Despliegue

**Telecatan** es una aplicación web de mensajería en tiempo real y streaming multimedia inspirada en Telegram Web.

## 1. Arquitectura de Base de Datos (Firestore)
- `/users/{userId}`: Datos privados del usuario (`email`, `storageUsedBytes`, `createdAt`, `updatedAt`). Acceso exclusivo del propietario.
- `/users_public/{userId}`: Perfil público buscable (`displayName`, `username`, `photoURL`, `bio`, `isOnline`, `isDiscoverable`, `lastSeen`).
- `/usernames/{username}`: Índice único para garantizar `@username` irrepetible.
- `/chats/{chatId}`: Conversaciones 1 a 1 (`dm_{uidA}_{uidB}`) y nube personal (`saved_{uid}`) con contadores `unreadA`/`unreadB`.
- `/chats/{chatId}/messages/{messageId}`: Historial persistente en tiempo real con `isRead`, `readAt` y metadatos de archivos adjuntos.
- `/files/{fileId}`: Metadatos persistentes de documentos, ZIP, APK, música y películas.

## 2. Backend de Streaming y Tiempo Real (`server.ts`)
- **Socket.io**: Gestión de presencia (`presence:snapshot`, `presence:update`), estado de escritura (`typing:state`) y notificaciones instantáneas (`message:ping`), autenticado mediante verificación criptográfica del ID Token de Firebase.
- **Subida por fragmentos (`/api/upload/*`)**: Divide archivos pesados (MP4, MKV, MP3, WAV, ZIP, APK) en fragmentos de 4 MB con barra de progreso real por bytes.
- **Streaming HTTP 206 (`/api/media/:fileId`)**: Soporte nativo de `Range` requests para reproducir y adelantar películas y audio sin descargar el archivo completo previamente.

## 3. Ejecución Local
```bash
npm install
npm run dev
```
La aplicación estará disponible en `http://localhost:3000`.

## 4. Despliegue en Producción
1. Compila el frontend con `npm run build`.
2. Despliega las reglas de Firestore (`firebase deploy --only firestore:rules`) o mediante Firebase Console.
3. Ejecuta el servidor Node/Express en Cloud Run, Railway, Fly.io o VPS con volumen persistente montado en `/storage`:
```bash
NODE_ENV=production npm start
```
*(Si despliegas el frontend en Vercel, apunta las rutas `/api/*` y `/socket.io/*` hacia tu instancia Node/Express o utiliza almacenamiento S3/R2 con URLs firmadas).*

import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BLUEPRINT_LIMITS,
  classifyFile,
  sanitizeAvatarUrl,
  type ReplyContext,
  type Room,
  type RoomJoinRequest,
  type RoomKind,
  type RoomMessage,
  type UserPublic,
} from '../types/telecatan';
import type { UploadedFileResult } from './uploader';

export function generateNewRoomId(): string {
  return doc(collection(db, 'rooms')).id;
}

export async function createRoom(
  admin: UserPublic,
  input: {
    roomId?: string;
    kind: RoomKind;
    title: string;
    description: string;
    avatarUrl: string;
    isDiscoverable: boolean;
  }
): Promise<Room> {
  const cleanTitle = input.title.trim().slice(0, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
  if (cleanTitle.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
    throw new Error('El nombre del canal o grupo es obligatorio.');
  }
  const cleanDesc = input.description.trim().slice(0, BLUEPRINT_LIMITS.ROOM_DESC_MAX);
  const cleanAvatar = sanitizeAvatarUrl(input.avatarUrl);
  const roomId = input.roomId && BLUEPRINT_LIMITS.ID_REGEX.test(input.roomId)
    ? input.roomId
    : generateNewRoomId();

  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', admin.uid);
  const userMembershipRef = doc(db, 'users', admin.uid, 'memberships', roomId);

  const initialSummary =
    input.kind === 'channel'
      ? 'Canal creado para compartir archivos y contenido.'
      : 'Grupo creado para chatear y compartir archivos.';

  try {
    const batch = writeBatch(db);
    batch.set(roomRef, {
      id: roomId,
      kind: input.kind,
      title: cleanTitle,
      titleLower: cleanTitle.toLowerCase(),
      description: cleanDesc,
      avatarUrl: cleanAvatar,
      adminId: admin.uid,
      isDiscoverable: input.isDiscoverable,
      memberCount: 1,
      lastMessageText: initialSummary,
      lastMessageType: 'text',
      lastMessageSenderId: admin.uid,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(memberRef, {
      uid: admin.uid,
      roomId,
      roomAdminId: admin.uid,
      role: 'admin',
      displayName: admin.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      username: admin.username,
      photoURL: (admin.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
      joinedAt: serverTimestamp(),
    });

    batch.set(userMembershipRef, {
      roomId,
      uid: admin.uid,
      role: 'admin',
      joinedAt: serverTimestamp(),
    });

    await batch.commit();
    const createdSnap = await getDoc(roomRef);
    return createdSnap.data() as Room;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }
}

export async function updateRoomDetails(
  roomId: string,
  updates: {
    title: string;
    description: string;
    avatarUrl: string;
    isDiscoverable: boolean;
  }
): Promise<void> {
  const cleanTitle = updates.title.trim().slice(0, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
  if (cleanTitle.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
    throw new Error('El nombre no puede estar vacío.');
  }
  const cleanDesc = updates.description.trim().slice(0, BLUEPRINT_LIMITS.ROOM_DESC_MAX);
  const cleanAvatar = sanitizeAvatarUrl(updates.avatarUrl);

  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      title: cleanTitle,
      titleLower: cleanTitle.toLowerCase(),
      description: cleanDesc,
      avatarUrl: cleanAvatar,
      isDiscoverable: updates.isDiscoverable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function searchDiscoverableRooms(rawSearch: string): Promise<Room[]> {
  const needle = rawSearch.trim().toLowerCase();
  try {
    const q = query(
      collection(db, 'rooms'),
      where('isDiscoverable', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    const list: Room[] = [];
    snap.forEach((d) => {
      const room = d.data() as Room;
      if (!needle || room.titleLower.includes(needle) || room.description.toLowerCase().includes(needle)) {
        list.push(room);
      }
    });
    list.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
    return list.slice(0, 25);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }
}

export async function requestToJoinRoom(
  room: Room,
  user: UserPublic,
  note = ''
): Promise<void> {
  const cleanNote = note.trim().slice(0, BLUEPRINT_LIMITS.JOIN_NOTE_MAX);
  const reqRef = doc(db, 'rooms', room.id, 'join_requests', user.uid);

  try {
    const batch = writeBatch(db);
    batch.set(reqRef, {
      uid: user.uid,
      roomId: room.id,
      roomAdminId: room.adminId,
      displayName: user.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      username: user.username,
      photoURL: (user.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
      note: cleanNote,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${room.id}/join_requests/${user.uid}`);
  }
}

export async function approveJoinRequest(req: RoomJoinRequest): Promise<void> {
  const reqRef = doc(db, 'rooms', req.roomId, 'join_requests', req.uid);
  const memberRef = doc(db, 'rooms', req.roomId, 'members', req.uid);
  const userMembershipRef = doc(db, 'users', req.uid, 'memberships', req.roomId);
  const roomRef = doc(db, 'rooms', req.roomId);

  try {
    const batch = writeBatch(db);
    batch.update(reqRef, {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    batch.set(memberRef, {
      uid: req.uid,
      roomId: req.roomId,
      roomAdminId: req.roomAdminId,
      role: 'member',
      displayName: req.displayName,
      username: req.username,
      photoURL: req.photoURL,
      joinedAt: serverTimestamp(),
    });
    batch.set(userMembershipRef, {
      roomId: req.roomId,
      uid: req.uid,
      role: 'member',
      joinedAt: serverTimestamp(),
    });
    batch.update(roomRef, {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${req.roomId}/join_requests/${req.uid}`);
  }
}

export async function rejectJoinRequest(req: RoomJoinRequest): Promise<void> {
  const reqRef = doc(db, 'rooms', req.roomId, 'join_requests', req.uid);
  try {
    await updateDoc(reqRef, {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${req.roomId}/join_requests/${req.uid}`);
  }
}

export async function sendRoomTextMessage(
  room: Room,
  sender: UserPublic,
  rawText: string,
  replyTo?: ReplyContext | null
): Promise<string> {
  const text = rawText.trim().slice(0, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return '';

  const messagesCol = collection(db, 'rooms', room.id, 'messages');
  const messageRef = doc(messagesCol);
  const messageId = messageRef.id;

  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      id: messageId,
      roomId: room.id,
      senderId: sender.uid,
      senderName: sender.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      senderUsername: sender.username,
      senderPhotoURL: (sender.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
      type: 'text',
      text,
      createdAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyToId = replyTo.replyToId;
      payload.replyToSenderName = replyTo.replyToSenderName.slice(0, 60);
      payload.replyToText = replyTo.replyToText.slice(0, 250);
      payload.replyToType = replyTo.replyToType;
    }
    batch.set(messageRef, payload);

    batch.update(doc(db, 'rooms', room.id), {
      lastMessageText: `${sender.displayName}: ${text}`.slice(
        0,
        BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX
      ),
      lastMessageType: 'text',
      lastMessageSenderId: sender.uid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${room.id}/messages/${messageId}`);
  }
}

export async function sendRoomMediaMessage(
  room: Room,
  sender: UserPublic,
  uploaded: UploadedFileResult,
  caption = '',
  replyTo?: ReplyContext | null
): Promise<string> {
  const { messageType } = classifyFile(uploaded.originalName, uploaded.mimeType);
  const cleanCaption = caption.trim().slice(0, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX);
  const cleanFileName = uploaded.originalName.slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX);

  const messagesCol = collection(db, 'rooms', room.id, 'messages');
  const messageRef = doc(messagesCol);
  const messageId = messageRef.id;

  const summaryPrefix =
    messageType === 'audio'
      ? 'Audio: '
      : messageType === 'video'
        ? 'Video: '
        : messageType === 'image'
          ? 'Imagen: '
          : 'Archivo: ';

  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      id: messageId,
      roomId: room.id,
      senderId: sender.uid,
      senderName: sender.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      senderUsername: sender.username,
      senderPhotoURL: (sender.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX),
      type: messageType,
      text: cleanCaption,
      fileId: uploaded.fileId,
      fileName: cleanFileName,
      fileMime: uploaded.mimeType.slice(0, 128),
      fileSizeBytes: uploaded.sizeBytes,
      fileUrl: uploaded.streamUrl.slice(0, 500),
      createdAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyToId = replyTo.replyToId;
      payload.replyToSenderName = replyTo.replyToSenderName.slice(0, 60);
      payload.replyToText = replyTo.replyToText.slice(0, 250);
      payload.replyToType = replyTo.replyToType;
    }
    batch.set(messageRef, payload);

    batch.update(doc(db, 'rooms', room.id), {
      lastMessageText: `${summaryPrefix}${cleanFileName}`.slice(
        0,
        BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX
      ),
      lastMessageType: messageType,
      lastMessageSenderId: sender.uid,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'users', sender.uid), {
      storageUsedBytes: increment(uploaded.sizeBytes),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${room.id}/messages/${messageId}`);
  }
}

function formatRoomMessagePreview(msg: {
  type: RoomMessage['type'];
  text: string;
  fileName?: string;
}): string {
  if (msg.text && msg.text.trim()) return msg.text.trim().slice(0, 250);
  if (msg.type === 'audio') return `Audio: ${msg.fileName || 'Pista'}`.slice(0, 250);
  if (msg.type === 'video') return `Video: ${msg.fileName || 'Clip'}`.slice(0, 250);
  if (msg.type === 'image') return `Imagen: ${msg.fileName || 'Foto'}`.slice(0, 250);
  if (msg.type === 'file') return `Archivo: ${msg.fileName || 'Documento'}`.slice(0, 250);
  return 'Mensaje';
}

export async function pinRoomMessage(
  roomId: string,
  msg: RoomMessage,
  pinnedByUid: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      pinnedMessageId: msg.id,
      pinnedMessageText: formatRoomMessagePreview(msg),
      pinnedMessageSenderName: msg.senderName.slice(0, 60),
      pinnedMessageType: msg.type,
      pinnedBy: pinnedByUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function unpinRoomMessage(roomId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      pinnedMessageId: '',
      pinnedMessageText: '',
      pinnedMessageSenderName: '',
      pinnedMessageType: 'text',
      pinnedBy: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function deleteRoomMessage(
  room: Room,
  msg: RoomMessage,
  remainingMessages: RoomMessage[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'rooms', room.id, 'messages', msg.id));

    const latest = remainingMessages[remainingMessages.length - 1];
    const roomUpdates: Record<string, unknown> = {
      lastMessageText: latest
        ? `${latest.senderName}: ${formatRoomMessagePreview(latest)}`.slice(
            0,
            BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX
          )
        : 'Sin mensajes',
      lastMessageType: latest ? latest.type : 'text',
      lastMessageSenderId: latest ? latest.senderId : '',
      updatedAt: serverTimestamp(),
    };

    if (room.pinnedMessageId === msg.id) {
      roomUpdates.pinnedMessageId = '';
      roomUpdates.pinnedMessageText = '';
      roomUpdates.pinnedMessageSenderName = '';
      roomUpdates.pinnedMessageType = 'text';
      roomUpdates.pinnedBy = '';
    }

    batch.update(doc(db, 'rooms', room.id), roomUpdates);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${room.id}/messages/${msg.id}`);
  }
}

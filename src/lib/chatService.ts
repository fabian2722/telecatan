import type { User } from 'firebase/auth';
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
  type Chat,
  type ChatMessage,
  classifyFile,
  type ReplyContext,
  type UserPrivate,
  type UserPublic,
} from '../types/telecatan';
import type { UploadedFileResult } from './uploader';

function sanitizeBaseUsername(seed: string): string {
  const cleaned = seed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = cleaned.length >= 3 ? cleaned : `user_${cleaned || 'catan'}`;
  return base.slice(0, 22);
}

async function pickAvailableUsername(seed: string, uid: string): Promise<string> {
  const base = sanitizeBaseUsername(seed);
  const candidates = [
    base,
    `${base}_${uid.slice(0, 4).toLowerCase()}`,
    `${base}_${Math.floor(100 + Math.random() * 900)}`,
  ];

  for (const candidate of candidates) {
    if (!BLUEPRINT_LIMITS.USERNAME_REGEX.test(candidate)) continue;
    const snap = await getDoc(doc(db, 'usernames', candidate));
    if (!snap.exists()) {
      return candidate;
    }
  }
  return `catan_${uid.slice(0, 8).toLowerCase()}`;
}

export async function ensureUserProfile(firebaseUser: User): Promise<{
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
}> {
  const uid = firebaseUser.uid;
  const pubRef = doc(db, 'users_public', uid);
  const privRef = doc(db, 'users', uid);
  const savedChatId = `saved_${uid}`;
  const savedChatRef = doc(db, 'chats', savedChatId);

  try {
    const [pubSnap, privSnap, savedSnap] = await Promise.all([
      getDoc(pubRef),
      getDoc(privRef),
      getDoc(savedChatRef),
    ]);

    if (pubSnap.exists() && privSnap.exists()) {
      const batch = writeBatch(db);
      batch.update(pubRef, {
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!savedSnap.exists()) {
        batch.set(savedChatRef, {
          id: savedChatId,
          type: 'saved',
          participantIds: [uid],
          memberA: uid,
          memberB: uid,
          unreadA: 0,
          unreadB: 0,
          lastMessageText: 'Tu nube personal para archivos, música y películas.',
          lastMessageType: 'text',
          lastMessageSenderId: uid,
          lastMessageAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();

      const freshPub = await getDoc(pubRef);
      return {
        publicProfile: freshPub.data() as UserPublic,
        privateProfile: privSnap.data() as UserPrivate,
      };
    }

    const displayName = (
      firebaseUser.displayName ||
      firebaseUser.email?.split('@')[0] ||
      'Usuario Telecatan'
    )
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

    const seed = firebaseUser.email?.split('@')[0] || displayName;
    const username = await pickAvailableUsername(seed, uid);
    const photoURL = (firebaseUser.photoURL || '').slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);

    const batch = writeBatch(db);
    if (!privSnap.exists()) {
      batch.set(privRef, {
        uid,
        email: firebaseUser.email || '',
        storageUsedBytes: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!pubSnap.exists()) {
      batch.set(pubRef, {
        uid,
        displayName,
        displayNameLower: displayName.toLowerCase(),
        username,
        photoURL,
        bio: 'Disponible en Telecatan',
        isOnline: true,
        isDiscoverable: true,
        lastSeen: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'usernames', username), {
        uid,
        username,
        createdAt: serverTimestamp(),
      });
    }
    if (!savedSnap.exists()) {
      batch.set(savedChatRef, {
        id: savedChatId,
        type: 'saved',
        participantIds: [uid],
        memberA: uid,
        memberB: uid,
        unreadA: 0,
        unreadB: 0,
        lastMessageText: 'Tu nube personal para archivos, música y películas.',
        lastMessageType: 'text',
        lastMessageSenderId: uid,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    const [createdPub, createdPriv] = await Promise.all([getDoc(pubRef), getDoc(privRef)]);
    return {
      publicProfile: createdPub.data() as UserPublic,
      privateProfile: createdPriv.data() as UserPrivate,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users_public/${uid}`);
  }
}

export async function updateUserPresence(uid: string, isOnline: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'users_public', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal background presence update
  }
}

export async function updateUserProfile(
  uid: string,
  oldUsername: string,
  updates: {
    displayName: string;
    username: string;
    bio: string;
    photoURL?: string;
    isDiscoverable: boolean;
  }
): Promise<void> {
  const cleanName = updates.displayName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  const cleanUsername = updates.username.trim().toLowerCase().replace(/^@+/, '');
  const cleanBio = updates.bio.trim().slice(0, BLUEPRINT_LIMITS.BIO_MAX);

  if (cleanName.length < BLUEPRINT_LIMITS.DISPLAY_NAME_MIN) {
    throw new Error('El nombre no puede estar vacío.');
  }
  if (
    cleanUsername.length < BLUEPRINT_LIMITS.USERNAME_MIN ||
    cleanUsername.length > BLUEPRINT_LIMITS.USERNAME_MAX ||
    !BLUEPRINT_LIMITS.USERNAME_REGEX.test(cleanUsername)
  ) {
    throw new Error(
      'El @username debe tener entre 3 y 32 caracteres (solo letras minúsculas, números y guion bajo).'
    );
  }

  let cleanPhotoUrl: string | undefined;
  if (typeof updates.photoURL === 'string') {
    const trimmed = updates.photoURL.trim().slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
    if (!trimmed) {
      cleanPhotoUrl = '';
    } else if (trimmed.startsWith('/api/media/')) {
      cleanPhotoUrl = trimmed;
    } else {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('La URL de la foto debe comenzar con https:// o http://');
      }
      cleanPhotoUrl = parsed.toString().slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
    }
  }

  try {
    const batch = writeBatch(db);
    if (cleanUsername !== oldUsername) {
      const targetUsernameRef = doc(db, 'usernames', cleanUsername);
      const existingSnap = await getDoc(targetUsernameRef);
      if (existingSnap.exists() && existingSnap.data()?.uid !== uid) {
        throw new Error(`El usuario @${cleanUsername} ya está ocupado.`);
      }
      batch.set(targetUsernameRef, {
        uid,
        username: cleanUsername,
        createdAt: serverTimestamp(),
      });
      if (oldUsername) {
        batch.delete(doc(db, 'usernames', oldUsername));
      }
    }

    const updatePayload: Record<string, unknown> = {
      displayName: cleanName,
      displayNameLower: cleanName.toLowerCase(),
      username: cleanUsername,
      bio: cleanBio,
      isDiscoverable: updates.isDiscoverable,
      updatedAt: serverTimestamp(),
    };
    if (cleanPhotoUrl !== undefined) {
      updatePayload.photoURL = cleanPhotoUrl;
    }

    batch.update(doc(db, 'users_public', uid), updatePayload);

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.includes('ya está ocupado')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `users_public/${uid}`);
  }
}

export async function searchDiscoverableUsers(
  rawSearch: string,
  currentUid: string
): Promise<UserPublic[]> {
  const needle = rawSearch.trim().toLowerCase().replace(/^@+/, '');
  if (!needle) return [];

  try {
    const resultsMap = new Map<string, UserPublic>();

    // Exact @username lookup
    if (BLUEPRINT_LIMITS.USERNAME_REGEX.test(needle) && needle.length >= 3) {
      const unameSnap = await getDoc(doc(db, 'usernames', needle));
      if (unameSnap.exists()) {
        const targetUid = unameSnap.data()?.uid as string | undefined;
        if (targetUid && targetUid !== currentUid) {
          const pubSnap = await getDoc(doc(db, 'users_public', targetUid));
          if (pubSnap.exists()) {
            const u = pubSnap.data() as UserPublic;
            resultsMap.set(u.uid, u);
          }
        }
      }
    }

    // Discoverable directory query
    const q = query(
      collection(db, 'users_public'),
      where('isDiscoverable', '==', true),
      limit(60)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const u = docSnap.data() as UserPublic;
      if (u.uid === currentUid) return;
      if (
        u.username.toLowerCase().includes(needle) ||
        u.displayNameLower.includes(needle)
      ) {
        resultsMap.set(u.uid, u);
      }
    });

    return Array.from(resultsMap.values()).slice(0, 25);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users_public');
  }
}

export async function getOrCreateDirectChat(currentUid: string, targetUid: string): Promise<Chat> {
  const isSaved = currentUid === targetUid;
  const sorted = isSaved ? [currentUid] : [currentUid, targetUid].sort();
  const chatId = isSaved ? `saved_${currentUid}` : `dm_${sorted[0]}_${sorted[1]}`;
  const chatRef = doc(db, 'chats', chatId);

  try {
    const existing = await getDoc(chatRef);
    if (existing.exists()) {
      return existing.data() as Chat;
    }

    const newChat = {
      id: chatId,
      type: isSaved ? ('saved' as const) : ('direct' as const),
      participantIds: sorted,
      memberA: sorted[0],
      memberB: isSaved ? sorted[0] : sorted[1],
      unreadA: 0,
      unreadB: 0,
      lastMessageText: isSaved
        ? 'Tu nube personal para archivos, música y películas.'
        : 'Chat iniciado en Telecatan',
      lastMessageType: 'text' as const,
      lastMessageSenderId: currentUid,
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(chatRef, newChat);
    await batch.commit();

    const created = await getDoc(chatRef);
    return created.data() as Chat;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chats/${chatId}`);
  }
}

export async function sendTextMessage(
  chat: Chat,
  senderUid: string,
  rawText: string,
  replyTo?: ReplyContext | null
): Promise<string> {
  const text = rawText.trim().slice(0, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX);
  if (!text) return '';

  const messagesCol = collection(db, 'chats', chat.id, 'messages');
  const messageRef = doc(messagesCol);
  const messageId = messageRef.id;

  const isSaved = chat.type === 'saved';
  const senderIsA = chat.memberA === senderUid;
  const nextUnreadA = isSaved ? 0 : senderIsA ? chat.unreadA : chat.unreadA + 1;
  const nextUnreadB = isSaved ? 0 : senderIsA ? chat.unreadB + 1 : chat.unreadB;

  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      id: messageId,
      chatId: chat.id,
      senderId: senderUid,
      participantIds: chat.participantIds,
      type: 'text',
      text,
      isRead: isSaved,
      createdAt: serverTimestamp(),
    };
    if (replyTo) {
      payload.replyToId = replyTo.replyToId;
      payload.replyToSenderName = replyTo.replyToSenderName.slice(0, 60);
      payload.replyToText = replyTo.replyToText.slice(0, 250);
      payload.replyToType = replyTo.replyToType;
    }
    batch.set(messageRef, payload);

    batch.update(doc(db, 'chats', chat.id), {
      lastMessageText: text.slice(0, BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX),
      lastMessageType: 'text',
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      unreadA: nextUnreadA,
      unreadB: nextUnreadB,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `chats/${chat.id}/messages/${messageId}`);
  }
}

export async function sendMediaMessage(
  chat: Chat,
  senderUid: string,
  uploaded: UploadedFileResult,
  caption = '',
  replyTo?: ReplyContext | null
): Promise<string> {
  const { messageType, category } = classifyFile(uploaded.originalName, uploaded.mimeType);
  const cleanCaption = caption.trim().slice(0, BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX);
  const cleanFileName = uploaded.originalName.slice(0, BLUEPRINT_LIMITS.FILE_NAME_MAX);

  const messagesCol = collection(db, 'chats', chat.id, 'messages');
  const messageRef = doc(messagesCol);
  const messageId = messageRef.id;
  const fileRef = doc(db, 'files', uploaded.fileId);

  const isSaved = chat.type === 'saved';
  const senderIsA = chat.memberA === senderUid;
  const nextUnreadA = isSaved ? 0 : senderIsA ? chat.unreadA : chat.unreadA + 1;
  const nextUnreadB = isSaved ? 0 : senderIsA ? chat.unreadB + 1 : chat.unreadB;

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
    batch.set(fileRef, {
      id: uploaded.fileId,
      ownerId: senderUid,
      chatId: chat.id,
      participantIds: chat.participantIds,
      originalName: cleanFileName,
      mimeType: uploaded.mimeType.slice(0, 128),
      category,
      sizeBytes: uploaded.sizeBytes,
      streamUrl: uploaded.streamUrl.slice(0, 500),
      createdAt: serverTimestamp(),
    });

    const msgPayload: Record<string, unknown> = {
      id: messageId,
      chatId: chat.id,
      senderId: senderUid,
      participantIds: chat.participantIds,
      type: messageType,
      text: cleanCaption,
      fileId: uploaded.fileId,
      fileName: cleanFileName,
      fileMime: uploaded.mimeType.slice(0, 128),
      fileSizeBytes: uploaded.sizeBytes,
      fileUrl: uploaded.streamUrl.slice(0, 500),
      isRead: isSaved,
      createdAt: serverTimestamp(),
    };
    if (replyTo) {
      msgPayload.replyToId = replyTo.replyToId;
      msgPayload.replyToSenderName = replyTo.replyToSenderName.slice(0, 60);
      msgPayload.replyToText = replyTo.replyToText.slice(0, 250);
      msgPayload.replyToType = replyTo.replyToType;
    }
    batch.set(messageRef, msgPayload);

    batch.update(doc(db, 'chats', chat.id), {
      lastMessageText: `${summaryPrefix}${cleanFileName}`.slice(
        0,
        BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX
      ),
      lastMessageType: messageType,
      lastMessageSenderId: senderUid,
      lastMessageAt: serverTimestamp(),
      unreadA: nextUnreadA,
      unreadB: nextUnreadB,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'users', senderUid), {
      storageUsedBytes: increment(uploaded.sizeBytes),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `chats/${chat.id}/messages/${messageId}`);
  }
}

export function formatMessagePreview(msg: {
  type: ChatMessage['type'];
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

export async function pinChatMessage(
  chatId: string,
  msg: ChatMessage,
  pinnedByUid: string,
  senderName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      pinnedMessageId: msg.id,
      pinnedMessageText: formatMessagePreview(msg),
      pinnedMessageSenderName: senderName.slice(0, 60),
      pinnedMessageType: msg.type,
      pinnedBy: pinnedByUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function unpinChatMessage(chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      pinnedMessageId: '',
      pinnedMessageText: '',
      pinnedMessageSenderName: '',
      pinnedMessageType: 'text',
      pinnedBy: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chatId}`);
  }
}

export async function deleteChatMessage(
  chat: Chat,
  msg: ChatMessage,
  remainingMessages: ChatMessage[],
  currentUid: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'chats', chat.id, 'messages', msg.id));

    if (msg.fileId && msg.senderId === currentUid) {
      batch.delete(doc(db, 'files', msg.fileId));
    }

    const latest = remainingMessages[remainingMessages.length - 1];
    const chatUpdates: Record<string, unknown> = {
      lastMessageText: latest
        ? formatMessagePreview(latest).slice(0, BLUEPRINT_LIMITS.LAST_MESSAGE_TEXT_MAX)
        : 'Sin mensajes',
      lastMessageType: latest ? latest.type : 'text',
      lastMessageSenderId: latest ? latest.senderId : '',
      updatedAt: serverTimestamp(),
    };

    if (chat.pinnedMessageId === msg.id) {
      chatUpdates.pinnedMessageId = '';
      chatUpdates.pinnedMessageText = '';
      chatUpdates.pinnedMessageSenderName = '';
      chatUpdates.pinnedMessageType = 'text';
      chatUpdates.pinnedBy = '';
    }

    batch.update(doc(db, 'chats', chat.id), chatUpdates);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `chats/${chat.id}/messages/${msg.id}`);
  }
}

export async function markChatMessagesAsRead(
  chat: Chat,
  currentUid: string,
  messages: ChatMessage[]
): Promise<void> {
  const unreadFromOther = messages.filter((m) => m.senderId !== currentUid && !m.isRead);
  const myUnreadCount = chat.memberA === currentUid ? chat.unreadA : chat.unreadB;

  if (unreadFromOther.length === 0 && myUnreadCount === 0) return;

  try {
    const batch = writeBatch(db);
    for (const msg of unreadFromOther.slice(0, 400)) {
      batch.update(doc(db, 'chats', chat.id, 'messages', msg.id), {
        isRead: true,
        readAt: serverTimestamp(),
      });
    }

    if (myUnreadCount > 0) {
      batch.update(
        doc(db, 'chats', chat.id),
        chat.memberA === currentUid
          ? { unreadA: 0, updatedAt: serverTimestamp() }
          : { unreadB: 0, updatedAt: serverTimestamp() }
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chats/${chat.id}`);
  }
}

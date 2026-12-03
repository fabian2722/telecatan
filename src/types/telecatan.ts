import type { Timestamp } from 'firebase/firestore';

export const BLUEPRINT_LIMITS = {
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 60,
  USERNAME_MIN: 3,
  USERNAME_MAX: 32,
  USERNAME_REGEX: /^[a-z0-9_]+$/,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  BIO_MAX: 180,
  PHOTO_URL_MAX: 500,
  ROOM_TITLE_MIN: 1,
  ROOM_TITLE_MAX: 80,
  ROOM_DESC_MAX: 300,
  JOIN_NOTE_MAX: 200,
  MESSAGE_TEXT_MAX: 4000,
  LAST_MESSAGE_TEXT_MAX: 500,
  FILE_NAME_MAX: 255,
} as const;

export type MessageMediaType = 'text' | 'audio' | 'video' | 'image' | 'file';
export type FileCategory = 'audio' | 'video' | 'image' | 'document';
export type RoomKind = 'group' | 'channel';
export type JoinRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ReplyContext {
  replyToId: string;
  replyToSenderName: string;
  replyToText: string;
  replyToType: MessageMediaType;
}

export interface UserPrivate {
  uid: string;
  email: string;
  storageUsedBytes: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserPublic {
  uid: string;
  displayName: string;
  displayNameLower: string;
  username: string;
  photoURL: string;
  bio: string;
  isOnline: boolean;
  isDiscoverable: boolean;
  lastSeen: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserRoomMembership {
  roomId: string;
  uid: string;
  role: 'admin' | 'member';
  joinedAt: Timestamp;
}

export interface Room {
  id: string;
  kind: RoomKind;
  title: string;
  titleLower: string;
  description: string;
  avatarUrl: string;
  adminId: string;
  isDiscoverable: boolean;
  memberCount: number;
  lastMessageText: string;
  lastMessageType: MessageMediaType;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp;
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  pinnedMessageSenderName?: string;
  pinnedMessageType?: MessageMediaType;
  pinnedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomMember {
  uid: string;
  roomId: string;
  roomAdminId: string;
  role: 'admin' | 'member';
  displayName: string;
  username: string;
  photoURL: string;
  joinedAt: Timestamp;
}

export interface RoomJoinRequest {
  uid: string;
  roomId: string;
  roomAdminId: string;
  displayName: string;
  username: string;
  photoURL: string;
  note: string;
  status: JoinRequestStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderPhotoURL: string;
  type: MessageMediaType;
  text: string;
  fileId?: string;
  fileName?: string;
  fileMime?: string;
  fileSizeBytes?: number;
  fileUrl?: string;
  replyToId?: string;
  replyToSenderName?: string;
  replyToText?: string;
  replyToType?: MessageMediaType;
  createdAt: Timestamp;
}

export interface Chat {
  id: string;
  type: 'direct' | 'saved';
  participantIds: string[];
  memberA: string;
  memberB: string;
  unreadA: number;
  unreadB: number;
  lastMessageText: string;
  lastMessageType: MessageMediaType;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp;
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  pinnedMessageSenderName?: string;
  pinnedMessageType?: MessageMediaType;
  pinnedBy?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  participantIds: string[];
  type: MessageMediaType;
  text: string;
  fileId?: string;
  fileName?: string;
  fileMime?: string;
  fileSizeBytes?: number;
  fileUrl?: string;
  replyToId?: string;
  replyToSenderName?: string;
  replyToText?: string;
  replyToType?: MessageMediaType;
  isRead: boolean;
  readAt?: Timestamp;
  editedAt?: Timestamp;
  createdAt: Timestamp;
}

export interface CloudFile {
  id: string;
  ownerId: string;
  chatId: string;
  participantIds: string[];
  originalName: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
  streamUrl: string;
  createdAt: Timestamp;
}

export interface UploadProgressTask {
  localId: string;
  chatId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  progressPct: number;
  uploadedBytes: number;
  status: 'uploading' | 'assembling' | 'error';
  errorMessage?: string;
}

export interface AudioTrack {
  fileId: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  streamUrl: string;
  chatId: string;
  senderName: string;
}

export interface VideoMediaItem {
  fileId: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  streamUrl: string;
}

export function sanitizeAvatarUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/media/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
    }
  } catch {
    // Invalid URL
  }
  throw new Error('La URL de la imagen debe comenzar con https:// o http://');
}

export function classifyFile(fileName: string, mimeType: string): {
  messageType: MessageMediaType;
  category: FileCategory;
} {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const mime = (mimeType || '').toLowerCase();

  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'].includes(ext)) {
    return { messageType: 'audio', category: 'audio' };
  }
  if (mime.startsWith('video/') || ['mp4', 'mkv', 'webm', 'mov', 'avi'].includes(ext)) {
    return { messageType: 'video', category: 'video' };
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    return { messageType: 'image', category: 'image' };
  }
  return { messageType: 'file', category: 'document' };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getAudioCoverUrl(streamUrl: string): string {
  if (!streamUrl) return '';
  const [base, query] = streamUrl.split('?');
  return `${base}/cover${query ? `?${query}` : ''}`;
}


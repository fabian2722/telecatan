import {
  Check,
  CheckCheck,
  Compass,
  FileText,
  Film,
  Image as ImageIcon,
  Megaphone,
  Menu,
  Moon,
  Music,
  Plus,
  Search,
  Sun,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { searchDiscoverableUsers } from '../lib/chatService';
import { searchDiscoverableRooms } from '../lib/roomService';
import type { Chat, Room, UserPublic } from '../types/telecatan';
import { Avatar } from './Avatar';

export type SidebarSelection =
  | { kind: 'chat'; id: string }
  | { kind: 'room'; id: string }
  | null;

interface ChatSidebarProps {
  currentUser: UserPublic;
  chats: Chat[];
  joinedRooms: Room[];
  usersById: Record<string, UserPublic>;
  onlineUids: Set<string>;
  typingByChat: Record<string, boolean>;
  pendingRequestsByRoom: Record<string, number>;
  selection: SidebarSelection;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenProfile: () => void;
  onOpenCreateRoom: () => void;
  onSelectChat: (chatId: string) => void;
  onSelectRoom: (room: Room) => void;
  onStartDirectChat: (targetUser: UserPublic) => void;
}

type ChatFilter = 'all' | 'unread' | 'rooms' | 'media';

function formatShortTimestamp(ts: { toDate?: () => Date } | undefined): string {
  const date = ts?.toDate ? ts.toDate() : null;
  if (!date) return '';
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (sameDay) {
    return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
}

export function ChatSidebar({
  currentUser,
  chats,
  joinedRooms,
  usersById,
  onlineUids,
  typingByChat,
  pendingRequestsByRoom,
  selection,
  theme,
  onToggleTheme,
  onOpenProfile,
  onOpenCreateRoom,
  onSelectChat,
  onSelectRoom,
  onStartDirectChat,
}: ChatSidebarProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [globalUsers, setGlobalUsers] = useState<UserPublic[]>([]);
  const [discoverRooms, setDiscoverRooms] = useState<Room[]>([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);

  const joinedRoomIds = new Set(joinedRooms.map((r) => r.id));

  useEffect(() => {
    const trimmed = searchTerm.trim();
    if (!trimmed && filter !== 'rooms') {
      setGlobalUsers([]);
      setDiscoverRooms([]);
      setSearchingGlobal(false);
      return;
    }

    let cancelled = false;
    setSearchingGlobal(true);
    const timer = setTimeout(async () => {
      try {
        const [users, rooms] = await Promise.all([
          trimmed ? searchDiscoverableUsers(trimmed, currentUser.uid) : Promise.resolve([]),
          searchDiscoverableRooms(trimmed),
        ]);
        if (!cancelled) {
          setGlobalUsers(users);
          setDiscoverRooms(rooms.filter((r) => !joinedRoomIds.has(r.id)));
        }
      } finally {
        if (!cancelled) {
          setSearchingGlobal(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm, filter, currentUser.uid, joinedRooms.length]);

  const needle = searchTerm.trim().toLowerCase().replace(/^@+/, '');

  type UnifiedEntry =
    | { kind: 'chat'; sortMs: number; chat: Chat }
    | { kind: 'room'; sortMs: number; room: Room };

  const unifiedEntries: UnifiedEntry[] = [];

  if (filter !== 'rooms') {
    for (const chat of chats) {
      const myUnread = chat.memberA === currentUser.uid ? chat.unreadA : chat.unreadB;
      if (filter === 'unread' && myUnread === 0) continue;
      if (filter === 'media' && chat.lastMessageType === 'text') continue;

      if (needle) {
        if (chat.type === 'saved') {
          if (!'mensajes guardados nube'.includes(needle)) continue;
        } else {
          const peerUid = chat.participantIds.find((id) => id !== currentUser.uid) || currentUser.uid;
          const peer = usersById[peerUid];
          const match =
            peer?.displayNameLower?.includes(needle) ||
            peer?.username?.includes(needle) ||
            chat.lastMessageText.toLowerCase().includes(needle);
          if (!match) continue;
        }
      }

      const sortMs = chat.lastMessageAt?.toMillis ? chat.lastMessageAt.toMillis() : 0;
      unifiedEntries.push({ kind: 'chat', sortMs, chat });
    }
  }

  if (filter === 'all' || filter === 'rooms' || filter === 'media') {
    for (const room of joinedRooms) {
      if (filter === 'media' && room.lastMessageType === 'text') continue;
      if (needle) {
        const match =
          room.titleLower.includes(needle) ||
          room.description.toLowerCase().includes(needle) ||
          room.lastMessageText.toLowerCase().includes(needle);
        if (!match) continue;
      }
      const sortMs = room.lastMessageAt?.toMillis ? room.lastMessageAt.toMillis() : 0;
      unifiedEntries.push({ kind: 'room', sortMs, room });
    }
  }

  unifiedEntries.sort((a, b) => b.sortMs - a.sortMs);

  const renderTypeIcon = (type: Chat['lastMessageType']) => {
    if (type === 'audio') return <Music className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    if (type === 'file') return <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    return null;
  };

  return (
    <aside className="w-full h-full flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none">
      {/* Top Bar */}
      <div className="px-3.5 pt-3.5 pb-3 flex items-center gap-2 border-b border-slate-200/70 dark:border-slate-800/80">
        <button
          type="button"
          onClick={onOpenProfile}
          title="Editar perfil y cuenta"
          aria-label="Abrir menú de perfil"
          className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar @usuario, canal o grupo..."
            className="w-full pl-9 pr-7 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenCreateRoom}
          title="Crear canal o grupo"
          aria-label="Crear canal o grupo"
          className="p-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Cambiar tema"
          title={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="px-3.5 py-2 border-b border-slate-200/70 dark:border-slate-800/80">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'unread', label: 'No leídos' },
              { id: 'rooms', label: 'Canales' },
              { id: 'media', label: 'Archivos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Feed + Global Discovery */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1">
        {(searchTerm.trim().length > 0 || filter === 'rooms') && (
          <div className="mb-3 space-y-2">
            {searchTerm.trim().length > 0 && (
              <div>
                <div className="px-3 py-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Usuarios</span>
                </div>

                {searchingGlobal ? (
                  <p className="px-3 py-1.5 text-xs text-slate-500">Buscando...</p>
                ) : globalUsers.length === 0 ? (
                  <p className="px-3 py-1 text-xs text-slate-500">
                    Sin usuarios que coincidan con &ldquo;{searchTerm}&rdquo;.
                  </p>
                ) : (
                  globalUsers.map((user) => {
                    const isUserOnline = onlineUids.has(user.uid) || user.isOnline;
                    return (
                      <button
                        key={user.uid}
                        type="button"
                        onClick={() => {
                          onStartDirectChat(user);
                          setSearchTerm('');
                        }}
                        className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 text-left transition-colors cursor-pointer"
                      >
                        <Avatar
                          name={user.displayName}
                          photoURL={user.photoURL}
                          isOnline={isUserOnline}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {user.displayName}
                            </span>
                            <span className="text-xs font-medium text-sky-600 dark:text-sky-400 shrink-0">
                              Chatear
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{user.username} · {isUserOnline ? 'en línea' : 'desconectado'}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {discoverRooms.length > 0 && (
              <div>
                <div className="px-3 py-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5" />
                  <span>Canales y grupos disponibles</span>
                </div>
                {discoverRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      onSelectRoom(room);
                      setSearchTerm('');
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 text-left transition-colors cursor-pointer"
                  >
                    <Avatar name={room.title} photoURL={room.avatarUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {room.title}
                        </span>
                        <span className="text-xs font-medium text-sky-600 dark:text-sky-400 shrink-0">
                          Solicitar
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono-tabular">
                        {room.kind === 'channel' ? 'Canal' : 'Grupo'} · {room.memberCount}{' '}
                        {room.memberCount === 1 ? 'miembro' : 'miembros'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="my-2 border-t border-slate-200 dark:border-slate-800" />
          </div>
        )}

        {unifiedEntries.length === 0 ? (
          <div className="px-4 py-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {filter === 'unread'
                ? 'No tienes mensajes sin leer'
                : filter === 'rooms'
                  ? 'Aún no perteneces a canales ni grupos'
                  : filter === 'media'
                    ? 'Sin conversaciones recientes de archivos'
                    : 'Sin conversaciones todavía'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Pulsa <span className="font-semibold">+</span> para crear tu propio canal o grupo, o
              busca un @username arriba.
            </p>
          </div>
        ) : (
          unifiedEntries.map((entry) => {
            if (entry.kind === 'room') {
              const room = entry.room;
              const isActive = selection?.kind === 'room' && selection.id === room.id;
              const pendingCount = pendingRequestsByRoom[room.id] || 0;

              return (
                <button
                  key={`room-${room.id}`}
                  type="button"
                  onClick={() => onSelectRoom(room)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-sky-500 text-white'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/75 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <Avatar name={room.title} photoURL={room.avatarUrl} size="md" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {room.kind === 'channel' ? (
                          <Megaphone
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? 'text-white' : 'text-sky-500'
                            }`}
                          />
                        ) : (
                          <Users
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? 'text-white' : 'text-sky-500'
                            }`}
                          />
                        )}
                        <span className="text-sm font-semibold truncate">{room.title}</span>
                      </div>
                      <span
                        className={`text-[11px] font-mono-tabular shrink-0 ${
                          isActive ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {formatShortTimestamp(room.lastMessageAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {!isActive && renderTypeIcon(room.lastMessageType)}
                        <span
                          className={`text-xs truncate ${
                            isActive ? 'text-sky-50' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {room.lastMessageText || 'Sin publicaciones'}
                        </span>
                      </div>
                      {pendingCount > 0 && (
                        <span
                          className={`px-1.5 h-5 rounded-full text-[11px] font-semibold font-mono-tabular flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-white text-sky-600'
                              : 'bg-amber-500 text-white'
                          }`}
                        >
                          {pendingCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            }

            const chat = entry.chat;
            const isSaved = chat.type === 'saved';
            const peerUid = isSaved
              ? currentUser.uid
              : chat.participantIds.find((id) => id !== currentUser.uid) || currentUser.uid;
            const peer = usersById[peerUid];
            const title = isSaved ? 'Mensajes guardados' : peer?.displayName || 'Usuario';
            const isPeerOnline = !isSaved && (onlineUids.has(peerUid) || Boolean(peer?.isOnline));
            const isActive = selection?.kind === 'chat' && selection.id === chat.id;
            const myUnread = chat.memberA === currentUser.uid ? chat.unreadA : chat.unreadB;
            const otherUnread = chat.memberA === currentUser.uid ? chat.unreadB : chat.unreadA;
            const sentByMe = chat.lastMessageSenderId === currentUser.uid;
            const isTyping = typingByChat[chat.id];

            return (
              <button
                key={`chat-${chat.id}`}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-sky-500 text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800/75 text-slate-900 dark:text-slate-100'
                }`}
              >
                <Avatar
                  name={title}
                  photoURL={peer?.photoURL}
                  isOnline={isPeerOnline}
                  isSaved={isSaved}
                  size="md"
                />

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">{title}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {sentByMe && !isSaved && (
                        otherUnread === 0 ? (
                          <CheckCheck
                            className={`w-3.5 h-3.5 ${
                              isActive ? 'text-white' : 'text-sky-500'
                            }`}
                          />
                        ) : (
                          <Check
                            className={`w-3.5 h-3.5 ${
                              isActive ? 'text-sky-100' : 'text-slate-400'
                            }`}
                          />
                        )
                      )}
                      <span
                        className={`text-[11px] font-mono-tabular ${
                          isActive ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {formatShortTimestamp(chat.lastMessageAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!isTyping && !isActive && renderTypeIcon(chat.lastMessageType)}
                      <span
                        className={`text-xs truncate ${
                          isTyping
                            ? isActive
                              ? 'text-white font-medium'
                              : 'text-sky-500 font-medium'
                            : isActive
                              ? 'text-sky-50'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {isTyping ? 'escribiendo...' : chat.lastMessageText || 'Sin mensajes'}
                      </span>
                    </div>

                    {myUnread > 0 && (
                      <span
                        className={`px-1.5 min-w-[20px] h-5 rounded-full text-[11px] font-semibold font-mono-tabular flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-white text-sky-600'
                            : 'bg-sky-500 text-white'
                        }`}
                      >
                        {myUnread}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Bottom Current User Strip */}
      <button
        type="button"
        onClick={onOpenProfile}
        className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-left cursor-pointer"
      >
        <Avatar
          name={currentUser.displayName}
          photoURL={currentUser.photoURL}
          isOnline={true}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            {currentUser.displayName}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
            @{currentUser.username}
          </p>
        </div>
        <span className="text-[11px] font-medium text-sky-600 dark:text-sky-400 shrink-0">
          Perfil
        </span>
      </button>
    </aside>
  );
}

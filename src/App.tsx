import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { AuthView } from './components/AuthView';
import { ChatMediaDrawer } from './components/ChatMediaDrawer';
import { ChatRoom } from './components/ChatRoom';
import { ChatSidebar, type SidebarSelection } from './components/ChatSidebar';
import { CinemaVideoModal } from './components/CinemaVideoModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingMusicPlayer } from './components/FloatingMusicPlayer';
import { ProfileModal } from './components/ProfileModal';
import { RoomDrawer } from './components/RoomDrawer';
import { RoomJoinView } from './components/RoomJoinView';
import { RoomModal } from './components/RoomModal';
import { RoomViewport } from './components/RoomViewport';
import {
  deleteChatMessage,
  ensureUserProfile,
  getOrCreateDirectChat,
  markChatMessagesAsRead,
  pinChatMessage,
  sendMediaMessage,
  sendTextMessage,
  unpinChatMessage,
  updateUserPresence,
} from './lib/chatService';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  deleteRoomMessage,
  pinRoomMessage,
  sendRoomMediaMessage,
  sendRoomTextMessage,
  unpinRoomMessage,
} from './lib/roomService';
import { connectTelecatanSocket, disconnectTelecatanSocket } from './lib/socket';
import { uploadFileInChunks } from './lib/uploader';
import type {
  AudioTrack,
  Chat,
  ChatMessage,
  ReplyContext,
  Room,
  RoomJoinRequest,
  RoomMember,
  RoomMessage,
  UploadProgressTask,
  UserPrivate,
  UserPublic,
  UserRoomMembership,
  VideoMediaItem,
} from './types/telecatan';

function TelecatanApp() {
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);

  const [chats, setChats] = useState<Chat[]>([]);
  const [memberships, setMemberships] = useState<Record<string, UserRoomMembership>>({});
  const [roomsById, setRoomsById] = useState<Record<string, Room>>({});
  const [previewRoom, setPreviewRoom] = useState<Room | null>(null);
  const [myJoinRequest, setMyJoinRequest] = useState<RoomJoinRequest | null>(null);

  const [usersById, setUsersById] = useState<Record<string, UserPublic>>({});
  const [selection, setSelection] = useState<SidebarSelection>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([]);
  const [roomMembers, setRoomMembers] = useState<RoomMember[]>([]);
  const [roomRequestsByRoom, setRoomRequestsByRoom] = useState<Record<string, RoomJoinRequest[]>>(
    {}
  );

  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<string, boolean>>({});

  const [uploadTasks, setUploadTasks] = useState<UploadProgressTask[]>([]);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [roomModalState, setRoomModalState] = useState<{
    open: boolean;
    editingRoom?: Room | null;
  }>({ open: false });
  const [showMediaDrawer, setShowMediaDrawer] = useState(false);
  const [mobileShowChat, setMobileShowChat] = useState(false);

  // Persistent Floating Music Player state (survives chat/room switching)
  const [activeAudioTrack, setActiveAudioTrack] = useState<AudioTrack | null>(null);
  const [audioPlaylist, setAudioPlaylist] = useState<AudioTrack[]>([]);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);

  // Integrated Cinema Video Modal
  const [activeVideo, setActiveVideo] = useState<VideoMediaItem | null>(null);
  const [videoPauseNonce, setVideoPauseNonce] = useState(0);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('telecatan_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  });

  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('telecatan_theme', theme);
  }, [theme]);

  // 1. Auth persistence & auto-profile creation
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setCurrentUser(null);
        setPrivateProfile(null);
        setAuthError(null);
        setChats([]);
        setMemberships({});
        setRoomsById({});
        setMessages([]);
        setRoomMessages([]);
        setSelection(null);
        disconnectTelecatanSocket();
        socketRef.current = null;
        setAuthReady(true);
        return;
      }

      try {
        setAuthError(null);
        const { publicProfile, privateProfile: priv } = await ensureUserProfile(fbUser);
        setCurrentUser(publicProfile);
        setPrivateProfile(priv);
        setSelection((prev) => prev || { kind: 'chat', id: `saved_${fbUser.uid}` });

        const idToken = await fbUser.getIdToken();
        const sock = connectTelecatanSocket(idToken);
        socketRef.current = sock;

        sock.off('presence:snapshot');
        sock.off('presence:update');
        sock.off('typing:update');

        sock.on('presence:snapshot', (uids: string[]) => {
          setOnlineUids(new Set(uids));
        });

        sock.on('presence:update', (evt: { uid: string; isOnline: boolean }) => {
          setOnlineUids((prev) => {
            const next = new Set(prev);
            if (evt.isOnline) next.add(evt.uid);
            else next.delete(evt.uid);
            return next;
          });
        });

        sock.on(
          'typing:update',
          (evt: { chatId: string; fromUid: string; isTyping: boolean }) => {
            setTypingByChat((prev) => ({
              ...prev,
              [evt.chatId]: evt.isTyping,
            }));
          }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error inicializando el perfil';
        setAuthError(msg);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;
    const handleUnload = () => {
      updateUserPresence(uid, false);
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [currentUser?.uid]);

  // 2. Real-time user docs + user memberships
  useEffect(() => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;

    const unsubPub = onSnapshot(
      doc(db, 'users_public', uid),
      (snap) => {
        if (snap.exists()) setCurrentUser(snap.data() as UserPublic);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users_public/${uid}`)
    );

    const unsubPriv = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) setPrivateProfile(snap.data() as UserPrivate);
      },
      (error) => handleFirestoreError(error, OperationType.GET, `users/${uid}`)
    );

    const unsubMemberships = onSnapshot(
      query(collection(db, 'users', uid, 'memberships'), where('uid', '==', uid)),
      (snap) => {
        const map: Record<string, UserRoomMembership> = {};
        snap.forEach((d) => {
          const m = d.data() as UserRoomMembership;
          map[m.roomId] = m;
        });
        setMemberships(map);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/memberships`)
    );

    return () => {
      unsubPub();
      unsubPriv();
      unsubMemberships();
    };
  }, [currentUser?.uid]);

  // 3. Subscribe to joined rooms in real time
  const membershipIdsKey = useMemo(() => Object.keys(memberships).sort().join(','), [memberships]);

  useEffect(() => {
    if (!currentUser?.uid || !membershipIdsKey) {
      setRoomsById({});
      return;
    }
    const ids = membershipIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((roomId) =>
      onSnapshot(
        doc(db, 'rooms', roomId),
        (snap) => {
          if (snap.exists()) {
            const room = snap.data() as Room;
            setRoomsById((prev) => ({ ...prev, [roomId]: room }));
          }
        },
        (error) => handleFirestoreError(error, OperationType.GET, `rooms/${roomId}`)
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [membershipIdsKey, currentUser?.uid]);

  // 4. Subscribe to pending join requests for rooms administered by currentUser
  const adminRoomIdsKey = useMemo(() => {
    if (!currentUser?.uid) return '';
    return Object.values(memberships)
      .filter((m) => m.role === 'admin')
      .map((m) => m.roomId)
      .sort()
      .join(',');
  }, [memberships, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || !adminRoomIdsKey) {
      setRoomRequestsByRoom({});
      return;
    }
    const uid = currentUser.uid;
    const ids = adminRoomIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((roomId) =>
      onSnapshot(
        query(
          collection(db, 'rooms', roomId, 'join_requests'),
          where('roomAdminId', '==', uid)
        ),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as RoomJoinRequest);
          setRoomRequestsByRoom((prev) => ({ ...prev, [roomId]: list }));
        },
        (error) =>
          handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/join_requests`)
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [adminRoomIdsKey, currentUser?.uid]);

  // 5. Real-time listener for user's direct/saved chats
  useEffect(() => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;
    const q = query(collection(db, 'chats'), where('participantIds', 'array-contains', uid));

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as Chat);
        list.sort((a, b) => {
          const ta = a.lastMessageAt?.toMillis ? a.lastMessageAt.toMillis() : 0;
          const tb = b.lastMessageAt?.toMillis ? b.lastMessageAt.toMillis() : 0;
          return tb - ta;
        });
        setChats(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'chats')
    );

    return () => unsub();
  }, [currentUser?.uid]);

  // 6. Subscribe to peer profiles referenced by active chats
  const peerUidsKey = useMemo(() => {
    if (!currentUser?.uid) return '';
    const set = new Set<string>();
    chats.forEach((c) => {
      c.participantIds.forEach((p) => {
        if (p !== currentUser.uid) set.add(p);
      });
    });
    return Array.from(set).sort().join(',');
  }, [chats, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser?.uid || !peerUidsKey) return;
    const peerUids = peerUidsKey.split(',').filter(Boolean);
    const unsubs = peerUids.map((peerUid) =>
      onSnapshot(
        doc(db, 'users_public', peerUid),
        (snap) => {
          if (snap.exists()) {
            const profile = snap.data() as UserPublic;
            setUsersById((prev) => ({ ...prev, [peerUid]: profile }));
          }
        },
        (error) => handleFirestoreError(error, OperationType.GET, `users_public/${peerUid}`)
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [peerUidsKey, currentUser?.uid]);

  const activeChat = useMemo(
    () =>
      selection?.kind === 'chat'
        ? chats.find((c) => c.id === selection.id) || null
        : null,
    [chats, selection]
  );

  const activeRoom = useMemo(() => {
    if (selection?.kind !== 'room') return null;
    return roomsById[selection.id] || (previewRoom?.id === selection.id ? previewRoom : null);
  }, [selection, roomsById, previewRoom]);

  const isMemberOfActiveRoom = Boolean(
    selection?.kind === 'room' && memberships[selection.id]
  );

  // 7a. Real-time messages for active direct/saved chat
  useEffect(() => {
    if (!currentUser?.uid || selection?.kind !== 'chat') {
      setMessages([]);
      return;
    }
    const chatId = selection.id;
    const q = query(
      collection(db, 'chats', chatId, 'messages'),
      where('participantIds', 'array-contains', currentUser.uid)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ChatMessage);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return ta - tb;
        });
        setMessages(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `chats/${chatId}/messages`)
    );

    return () => unsub();
  }, [selection, currentUser?.uid]);

  useEffect(() => {
    if (!activeChat || !currentUser?.uid) return;
    markChatMessagesAsRead(activeChat, currentUser.uid, messages);
  }, [activeChat, currentUser?.uid, messages]);

  // 7b. Real-time messages & members for active room (if approved member), OR join_request status (if not member)
  useEffect(() => {
    if (!currentUser?.uid || selection?.kind !== 'room') {
      setRoomMessages([]);
      setRoomMembers([]);
      setMyJoinRequest(null);
      return;
    }

    const roomId = selection.id;
    const uid = currentUser.uid;
    const membership = memberships[roomId];

    if (!membership) {
      setRoomMessages([]);
      setRoomMembers([]);
      const unsubReq = onSnapshot(
        doc(db, 'rooms', roomId, 'join_requests', uid),
        (snap) => {
          setMyJoinRequest(snap.exists() ? (snap.data() as RoomJoinRequest) : null);
        },
        (error) =>
          handleFirestoreError(error, OperationType.GET, `rooms/${roomId}/join_requests/${uid}`)
      );
      return () => unsubReq();
    }

    setMyJoinRequest(null);
    const unsubMsgs = onSnapshot(
      collection(db, 'rooms', roomId, 'messages'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as RoomMessage);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return ta - tb;
        });
        setRoomMessages(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/messages`)
    );

    let unsubMembers: (() => void) | undefined;
    if (membership.role === 'admin') {
      unsubMembers = onSnapshot(
        query(collection(db, 'rooms', roomId, 'members'), where('roomAdminId', '==', uid)),
        (snap) => {
          setRoomMembers(snap.docs.map((d) => d.data() as RoomMember));
        },
        (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/members`)
      );
    } else {
      setRoomMembers([]);
    }

    return () => {
      unsubMsgs();
      if (unsubMembers) unsubMembers();
    };
  }, [selection, currentUser?.uid, memberships]);

  const handleStartDirectChat = async (targetUser: UserPublic) => {
    if (!currentUser) return;
    setUsersById((prev) => ({ ...prev, [targetUser.uid]: targetUser }));
    const chat = await getOrCreateDirectChat(currentUser.uid, targetUser.uid);
    setSelection({ kind: 'chat', id: chat.id });
    setMobileShowChat(true);
  };

  const handleSendText = async (text: string, replyTo?: ReplyContext | null) => {
    if (!activeChat || !currentUser) return;
    const messageId = await sendTextMessage(activeChat, currentUser.uid, text, replyTo);
    const peerUid = activeChat.participantIds.find((p) => p !== currentUser.uid);
    if (peerUid && socketRef.current) {
      socketRef.current.emit('message:ping', {
        chatId: activeChat.id,
        toUid: peerUid,
        messageId,
      });
    }
  };

  const handleUploadFiles = async (
    files: FileList | File[],
    caption = '',
    targetRoom?: Room | null,
    replyTo?: ReplyContext | null
  ) => {
    if (!currentUser) return;
    const containerId = targetRoom ? targetRoom.id : activeChat?.id;
    if (!containerId) return;

    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      const localId = `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;

      setUploadTasks((prev) => [
        ...prev,
        {
          localId,
          chatId: containerId,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          progressPct: 0,
          uploadedBytes: 0,
          status: 'uploading',
        },
      ]);

      try {
        const uploaded = await uploadFileInChunks(
          file,
          containerId,
          (uploadedBytes, _totalBytes, pct, stage) => {
            setUploadTasks((prev) =>
              prev.map((t) =>
                t.localId === localId
                  ? { ...t, uploadedBytes, progressPct: pct, status: stage }
                  : t
              )
            );
          }
        );

        if (targetRoom) {
          await sendRoomMediaMessage(
            targetRoom,
            currentUser,
            uploaded,
            i === 0 ? caption : '',
            i === 0 ? replyTo : null
          );
        } else if (activeChat) {
          await sendMediaMessage(
            activeChat,
            currentUser.uid,
            uploaded,
            i === 0 ? caption : '',
            i === 0 ? replyTo : null
          );
        }

        setUploadTasks((prev) => prev.filter((t) => t.localId !== localId));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al subir archivo';
        setUploadTasks((prev) =>
          prev.map((t) =>
            t.localId === localId ? { ...t, status: 'error', errorMessage: msg } : t
          )
        );
      }
    }
  };

  const handleTypingChange = useCallback(
    (isTyping: boolean) => {
      if (!activeChat || !currentUser || activeChat.type === 'saved') return;
      const peerUid = activeChat.participantIds.find((p) => p !== currentUser.uid);
      if (!peerUid || !socketRef.current) return;
      socketRef.current.emit('typing:state', {
        chatId: activeChat.id,
        toUid: peerUid,
        isTyping,
      });
    },
    [activeChat, currentUser]
  );

  const activeChatPlaylist = useMemo<AudioTrack[]>(() => {
    if (!activeChat) return [];
    return messages
      .filter((m) => m.type === 'audio' && m.fileUrl)
      .map((m) => ({
        fileId: m.fileId || m.id,
        title: m.fileName || 'Pista de audio',
        mimeType: m.fileMime || 'audio/mpeg',
        sizeBytes: m.fileSizeBytes || 0,
        streamUrl: m.fileUrl!,
        chatId: activeChat.id,
        senderName:
          usersById[m.senderId]?.displayName ||
          (m.senderId === currentUser?.uid ? currentUser.displayName : 'Contacto'),
      }));
  }, [activeChat, messages, usersById, currentUser?.uid, currentUser?.displayName]);

  const activeRoomPlaylist = useMemo<AudioTrack[]>(() => {
    if (!activeRoom) return [];
    return roomMessages
      .filter((m) => m.type === 'audio' && m.fileUrl)
      .map((m) => ({
        fileId: m.fileId || m.id,
        title: m.fileName || 'Pista de audio',
        mimeType: m.fileMime || 'audio/mpeg',
        sizeBytes: m.fileSizeBytes || 0,
        streamUrl: m.fileUrl!,
        chatId: activeRoom.id,
        senderName: m.senderName,
      }));
  }, [activeRoom, roomMessages]);

  useEffect(() => {
    if (!activeAudioTrack) return;
    if (activeChat && activeAudioTrack.chatId === activeChat.id && activeChatPlaylist.length > 0) {
      setAudioPlaylist(activeChatPlaylist);
    } else if (
      activeRoom &&
      activeAudioTrack.chatId === activeRoom.id &&
      activeRoomPlaylist.length > 0
    ) {
      setAudioPlaylist(activeRoomPlaylist);
    }
  }, [activeAudioTrack, activeChat, activeRoom, activeChatPlaylist, activeRoomPlaylist]);

  const handlePlayAudio = useCallback((track: AudioTrack, playlist?: AudioTrack[]) => {
    setActiveAudioTrack(track);
    if (playlist && playlist.length > 0) {
      setAudioPlaylist(playlist);
    } else {
      setAudioPlaylist((prev) =>
        prev.some((t) => t.fileId === track.fileId) ? prev : [...prev, track]
      );
    }
    setIsAudioPlaying(true);
  }, []);

  const handleNextTrack = useCallback(() => {
    if (!activeAudioTrack || audioPlaylist.length === 0) return;
    const idx = audioPlaylist.findIndex((t) => t.fileId === activeAudioTrack.fileId);
    const nextIdx = (idx + 1) % audioPlaylist.length;
    setActiveAudioTrack(audioPlaylist[nextIdx]);
    setIsAudioPlaying(true);
  }, [activeAudioTrack, audioPlaylist]);

  const handlePrevTrack = useCallback(() => {
    if (!activeAudioTrack || audioPlaylist.length === 0) return;
    const idx = audioPlaylist.findIndex((t) => t.fileId === activeAudioTrack.fileId);
    const prevIdx = (idx - 1 + audioPlaylist.length) % audioPlaylist.length;
    setActiveAudioTrack(audioPlaylist[prevIdx]);
    setIsAudioPlaying(true);
  }, [activeAudioTrack, audioPlaylist]);

  const handlePlayVideo = useCallback((video: VideoMediaItem) => {
    setIsAudioPlaying(false);
    setActiveVideo(video);
  }, []);

  useEffect(() => {
    if (isAudioPlaying) {
      setVideoPauseNonce((n) => n + 1);
    }
  }, [isAudioPlaying]);

  if (!authReady) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-slate-950 text-slate-100 gap-4">
        <div className="w-12 h-12 rounded-2xl bg-sky-500 flex items-center justify-center text-white">
          <Send className="w-6 h-6 -ml-0.5" />
        </div>
        <p className="font-display text-base font-medium text-slate-300">
          Iniciando Telecatan...
        </p>
      </div>
    );
  }

  if (!currentUser && authError) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-950 text-slate-100 p-6">
        <div className="max-w-md w-full rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            No se pudo inicializar tu perfil
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed break-words">{authError}</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold cursor-pointer"
            >
              Reintentar
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthView />;
  }

  const activePeerUid =
    activeChat && activeChat.type !== 'saved'
      ? activeChat.participantIds.find((p) => p !== currentUser.uid) || null
      : null;
  const activePeer = activePeerUid ? usersById[activePeerUid] || null : null;
  const isActivePeerOnline = Boolean(
    activePeerUid && (onlineUids.has(activePeerUid) || activePeer?.isOnline)
  );

  const enrichedUsersById: Record<string, UserPublic> = {
    ...usersById,
    [currentUser.uid]: currentUser,
  };

  const pendingRequestsByRoom: Record<string, number> = {};
  Object.entries(roomRequestsByRoom).forEach(([rId, list]) => {
    pendingRequestsByRoom[rId] = list.filter((r) => r.status === 'pending').length;
  });

  const joinedRooms = Object.values(roomsById);

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Sidebar */}
      <div
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } w-full md:w-[330px] lg:w-[360px] shrink-0 h-full`}
      >
        <ChatSidebar
          currentUser={currentUser}
          chats={chats}
          joinedRooms={joinedRooms}
          usersById={enrichedUsersById}
          onlineUids={onlineUids}
          typingByChat={typingByChat}
          pendingRequestsByRoom={pendingRequestsByRoom}
          selection={selection}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onOpenProfile={() => setShowProfileModal(true)}
          onOpenCreateRoom={() => setRoomModalState({ open: true, editingRoom: null })}
          onSelectChat={(chatId) => {
            setPreviewRoom(null);
            setSelection({ kind: 'chat', id: chatId });
            setMobileShowChat(true);
          }}
          onSelectRoom={(room) => {
            setPreviewRoom(room);
            setSelection({ kind: 'room', id: room.id });
            setMobileShowChat(true);
          }}
          onStartDirectChat={handleStartDirectChat}
        />
      </div>

      {/* Main Viewport */}
      <main
        className={`${
          mobileShowChat ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 h-full flex-col`}
      >
        <FloatingMusicPlayer
          track={activeAudioTrack}
          playlist={audioPlaylist}
          isPlaying={isAudioPlaying}
          onTogglePlay={() => setIsAudioPlaying((p) => !p)}
          onSelectTrack={(t) => {
            setActiveAudioTrack(t);
            setIsAudioPlaying(true);
          }}
          onNext={handleNextTrack}
          onPrev={handlePrevTrack}
          onClose={() => {
            setIsAudioPlaying(false);
            setActiveAudioTrack(null);
          }}
          onPlayStateChange={setIsAudioPlaying}
        />

        <div className="flex-1 min-h-0 flex">
          {activeChat ? (
            <>
              <ChatRoom
                chat={activeChat}
                currentUser={currentUser}
                peer={activePeer}
                isPeerOnline={isActivePeerOnline}
                isPeerTyping={Boolean(typingByChat[activeChat.id])}
                messages={messages}
                usersById={enrichedUsersById}
                uploadTasks={uploadTasks}
                activeAudioTrack={activeAudioTrack}
                isAudioPlaying={isAudioPlaying}
                showDrawer={showMediaDrawer}
                onBackMobile={() => setMobileShowChat(false)}
                onToggleDrawer={() => setShowMediaDrawer((d) => !d)}
                onSendText={handleSendText}
                onUploadFiles={(files, cap, replyTo) => handleUploadFiles(files, cap, null, replyTo)}
                onDeleteMessage={async (msg) => {
                  const remaining = messages.filter((m) => m.id !== msg.id);
                  await deleteChatMessage(activeChat, msg, remaining, currentUser.uid);
                }}
                onPinMessage={async (msg) => {
                  const senderName =
                    enrichedUsersById[msg.senderId]?.displayName || currentUser.displayName;
                  await pinChatMessage(activeChat.id, msg, currentUser.uid, senderName);
                }}
                onUnpinMessage={async () => {
                  await unpinChatMessage(activeChat.id);
                }}
                onTypingChange={handleTypingChange}
                onPlayAudio={handlePlayAudio}
                onToggleAudioPlay={() => setIsAudioPlaying((p) => !p)}
                onPlayVideo={handlePlayVideo}
              />

              {showMediaDrawer && (
                <div className="fixed inset-y-0 right-0 z-40 flex lg:static lg:z-auto shadow-2xl lg:shadow-none">
                  <ChatMediaDrawer
                    peer={activePeer}
                    isSaved={activeChat.type === 'saved'}
                    isOnline={isActivePeerOnline}
                    messages={messages}
                    usersById={enrichedUsersById}
                    onClose={() => setShowMediaDrawer(false)}
                    onPlayAudio={(track) => handlePlayAudio(track, activeChatPlaylist)}
                    onPlayVideo={handlePlayVideo}
                  />
                </div>
              )}
            </>
          ) : activeRoom ? (
            isMemberOfActiveRoom ? (
              <>
                <RoomViewport
                  room={activeRoom}
                  currentUser={currentUser}
                  messages={roomMessages}
                  pendingRequestCount={pendingRequestsByRoom[activeRoom.id] || 0}
                  uploadTasks={uploadTasks}
                  activeAudioTrack={activeAudioTrack}
                  isAudioPlaying={isAudioPlaying}
                  showDrawer={showMediaDrawer}
                  onBackMobile={() => setMobileShowChat(false)}
                  onToggleDrawer={() => setShowMediaDrawer((d) => !d)}
                  onOpenEditRoom={() =>
                    setRoomModalState({ open: true, editingRoom: activeRoom })
                  }
                  onSendText={async (text, replyTo) => {
                    await sendRoomTextMessage(activeRoom, currentUser, text, replyTo);
                  }}
                  onUploadFiles={(files, cap, replyTo) =>
                    handleUploadFiles(files, cap, activeRoom, replyTo)
                  }
                  onDeleteMessage={async (msg) => {
                    const remaining = roomMessages.filter((m) => m.id !== msg.id);
                    await deleteRoomMessage(activeRoom, msg, remaining);
                  }}
                  onPinMessage={async (msg) => {
                    await pinRoomMessage(activeRoom.id, msg, currentUser.uid);
                  }}
                  onUnpinMessage={async () => {
                    await unpinRoomMessage(activeRoom.id);
                  }}
                  onPlayAudio={handlePlayAudio}
                  onToggleAudioPlay={() => setIsAudioPlaying((p) => !p)}
                  onPlayVideo={handlePlayVideo}
                />

                {showMediaDrawer && (
                  <div className="fixed inset-y-0 right-0 z-40 flex lg:static lg:z-auto shadow-2xl lg:shadow-none">
                    <RoomDrawer
                      room={activeRoom}
                      isAdmin={activeRoom.adminId === currentUser.uid}
                      members={roomMembers}
                      joinRequests={roomRequestsByRoom[activeRoom.id] || []}
                      messages={roomMessages}
                      onClose={() => setShowMediaDrawer(false)}
                      onOpenEdit={() =>
                        setRoomModalState({ open: true, editingRoom: activeRoom })
                      }
                      onPlayAudio={(track) => handlePlayAudio(track, activeRoomPlaylist)}
                      onPlayVideo={handlePlayVideo}
                    />
                  </div>
                )}
              </>
            ) : (
              <RoomJoinView
                room={activeRoom}
                currentUser={currentUser}
                existingRequest={myJoinRequest}
                onBackMobile={() => setMobileShowChat(false)}
              />
            )
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-14 h-14 rounded-2xl bg-sky-500/15 text-sky-500 flex items-center justify-center mb-4">
                <Send className="w-7 h-7 -ml-0.5" />
              </div>
              <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                Selecciona una conversación o canal
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
                Elige un chat, crea un nuevo canal o grupo para subir archivos o busca un contacto
                por @username.
              </p>
            </div>
          )}
        </div>
      </main>

      {showProfileModal && (
        <ProfileModal
          publicProfile={currentUser}
          privateProfile={privateProfile}
          onClose={() => setShowProfileModal(false)}
          onSignOut={async () => {
            await updateUserPresence(currentUser.uid, false);
            await signOut(auth);
            setShowProfileModal(false);
          }}
        />
      )}

      {roomModalState.open && (
        <RoomModal
          currentUser={currentUser}
          editingRoom={roomModalState.editingRoom}
          onClose={() => setRoomModalState({ open: false, editingRoom: null })}
          onSaved={(roomId) => {
            setRoomModalState({ open: false, editingRoom: null });
            setSelection({ kind: 'room', id: roomId });
            setMobileShowChat(true);
          }}
        />
      )}

      <CinemaVideoModal
        video={activeVideo}
        pauseSignal={videoPauseNonce}
        onVideoPlay={() => setIsAudioPlaying(false)}
        onClose={() => setActiveVideo(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TelecatanApp />
    </ErrorBoundary>
  );
}

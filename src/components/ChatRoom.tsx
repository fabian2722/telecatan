import {
  ArrowLeft,
  Check,
  CheckCheck,
  Download,
  FileArchive,
  FileText,
  Film,
  Music,
  PanelRight,
  Paperclip,
  Pause,
  Pin,
  PinOff,
  Play,
  Reply,
  Send,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  BLUEPRINT_LIMITS,
  formatBytes,
  type AudioTrack,
  type Chat,
  type ChatMessage,
  type ReplyContext,
  type UploadProgressTask,
  type UserPublic,
  type VideoMediaItem,
} from '../types/telecatan';
import { AudioArtwork } from './AudioArtwork';
import { Avatar } from './Avatar';

interface ChatRoomProps {
  chat: Chat;
  currentUser: UserPublic;
  peer: UserPublic | null;
  isPeerOnline: boolean;
  isPeerTyping: boolean;
  messages: ChatMessage[];
  usersById: Record<string, UserPublic>;
  uploadTasks: UploadProgressTask[];
  activeAudioTrack: AudioTrack | null;
  isAudioPlaying: boolean;
  showDrawer: boolean;
  onBackMobile: () => void;
  onToggleDrawer: () => void;
  onSendText: (text: string, replyTo?: ReplyContext | null) => Promise<void>;
  onUploadFiles: (
    files: FileList | File[],
    caption?: string,
    replyTo?: ReplyContext | null
  ) => Promise<void>;
  onDeleteMessage: (msg: ChatMessage) => Promise<void>;
  onPinMessage: (msg: ChatMessage) => Promise<void>;
  onUnpinMessage: () => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  onPlayAudio: (track: AudioTrack, playlist: AudioTrack[]) => void;
  onToggleAudioPlay: () => void;
  onPlayVideo: (video: VideoMediaItem) => void;
}

function formatMessageTime(msg: ChatMessage): string {
  const date = msg.createdAt?.toDate ? msg.createdAt.toDate() : null;
  if (!date) return 'Enviando';
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(date: Date): string {
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isToday) return 'Hoy';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear();
  if (isYesterday) return 'Ayer';

  return date.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function getFileExtension(name?: string): string {
  const ext = name?.split('.').pop()?.toUpperCase();
  return ext && ext.length <= 5 ? ext : 'FILE';
}

export function ChatRoom({
  chat,
  currentUser,
  peer,
  isPeerOnline,
  isPeerTyping,
  messages,
  usersById,
  uploadTasks,
  activeAudioTrack,
  isAudioPlaying,
  showDrawer,
  onBackMobile,
  onToggleDrawer,
  onSendText,
  onUploadFiles,
  onDeleteMessage,
  onPinMessage,
  onUnpinMessage,
  onTypingChange,
  onPlayAudio,
  onToggleAudioPlay,
  onPlayVideo,
}: ChatRoomProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyContext | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pendingDeleteMsg, setPendingDeleteMsg] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isSaved = chat.type === 'saved';
  const title = isSaved ? 'Mensajes guardados' : peer?.displayName || 'Usuario';

  const chatPlaylist: AudioTrack[] = messages
    .filter((m) => m.type === 'audio' && m.fileUrl)
    .map((m) => ({
      fileId: m.fileId || m.id,
      title: m.fileName || 'Pista de audio',
      mimeType: m.fileMime || 'audio/mpeg',
      sizeBytes: m.fileSizeBytes || 0,
      streamUrl: m.fileUrl!,
      chatId: chat.id,
      senderName: usersById[m.senderId]?.displayName || 'Contacto',
    }));

  useEffect(() => {
    setReplyingTo(null);
    setPendingDeleteMsg(null);
  }, [chat.id]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, uploadTasks.length, chat.id]);

  const scrollToMessage = (messageId?: string) => {
    if (!messageId) return;
    const node = document.getElementById(`chat-msg-${messageId}`);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(messageId);
      setTimeout(() => {
        setHighlightedId((prev) => (prev === messageId ? null : prev));
      }, 1600);
    }
  };

  const buildReplyContext = (msg: ChatMessage): ReplyContext => {
    const senderName =
      msg.senderId === currentUser.uid
        ? currentUser.displayName
        : usersById[msg.senderId]?.displayName || title;
    const summary =
      msg.text?.trim() ||
      (msg.type === 'audio'
        ? `Audio: ${msg.fileName || 'Pista'}`
        : msg.type === 'video'
          ? `Video: ${msg.fileName || 'Clip'}`
          : msg.type === 'image'
            ? `Imagen: ${msg.fileName || 'Foto'}`
            : `Archivo: ${msg.fileName || 'Documento'}`);
    return {
      replyToId: msg.id,
      replyToSenderName: senderName.slice(0, 60),
      replyToText: summary.slice(0, 250),
      replyToType: msg.type,
    };
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (isSaved) return;
    onTypingChange(val.trim().length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      onTypingChange(false);
    }, 2000);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    const replySnapshot = replyingTo;
    setSending(true);
    setDraft('');
    setReplyingTo(null);
    onTypingChange(false);
    try {
      await onSendText(trimmed, replySnapshot);
    } finally {
      setSending(false);
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const replySnapshot = replyingTo;
      setReplyingTo(null);
      await onUploadFiles(e.dataTransfer.files, draft.trim(), replySnapshot);
      setDraft('');
    }
  };

  const renderFileIcon = (fileName?: string) => {
    const ext = fileName?.split('.').pop()?.toLowerCase() || '';
    if (ext === 'apk') return <Smartphone className="w-5 h-5" />;
    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return <FileArchive className="w-5 h-5" />;
    return <FileText className="w-5 h-5" />;
  };

  let lastDayKey = '';

  return (
    <section
      onDragEnter={handleDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex-1 h-full flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden"
    >
      {/* Subtle Background Layer */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04] dark:opacity-[0.14] bg-cover bg-center"
        style={{
          backgroundImage:
            "url('/src/assets/images/telecatan_ambient_backdrop_1796252923791.jpg')",
        }}
      />

      {/* Header */}
      <header className="relative z-20 px-4 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Volver a chats"
            className="md:hidden p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <Avatar
            name={title}
            photoURL={peer?.photoURL}
            isOnline={!isSaved && isPeerOnline}
            isSaved={isSaved}
            size="sm"
          />

          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
              {title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {isSaved
                ? 'Nube personal · archivos, música y películas'
                : isPeerTyping
                  ? 'escribiendo...'
                  : isPeerOnline
                    ? `@${peer?.username || 'usuario'} · en línea`
                    : `@${peer?.username || 'usuario'} · desconectado`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-label="Ver multimedia y archivos compartidos"
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer shrink-0 ${
            showDrawer
              ? 'bg-sky-500 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <PanelRight className="w-4 h-4" />
          <span className="hidden sm:inline">Archivos</span>
        </button>
      </header>

      {/* Pinned Message Banner */}
      {chat.pinnedMessageId && (
        <div className="relative z-20 px-4 py-2 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => scrollToMessage(chat.pinnedMessageId)}
            className="min-w-0 flex-1 flex items-center gap-2.5 text-left group cursor-pointer"
          >
            <div className="w-1 h-8 rounded-full bg-sky-500 shrink-0" />
            <Pin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 truncate">
                Mensaje fijado · {chat.pinnedMessageSenderName || 'Chat'}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                {chat.pinnedMessageText || 'Mensaje'}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => void onUnpinMessage()}
            title="Desfijar mensaje"
            aria-label="Desfijar mensaje"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Drag & Drop Full Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-40 bg-sky-950/80 backdrop-blur-xs border-2 border-dashed border-sky-400 m-3 rounded-2xl flex flex-col items-center justify-center text-center p-6 pointer-events-none">
          <UploadCloud className="w-12 h-12 text-sky-400 mb-3" />
          <p className="font-display text-lg font-semibold text-white">
            Suelta tus archivos aquí para subirlos
          </p>
          <p className="text-sm text-sky-200 mt-1">
            Soporta películas MP4/MKV, música MP3/WAV, imágenes, ZIP, APK y documentos
          </p>
        </div>
      )}

      {/* Message Feed */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-2">
            <p className="font-display text-base font-semibold text-slate-800 dark:text-slate-200">
              {isSaved ? 'Tu bóveda en la nube está lista' : `Empieza a chatear con ${title}`}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Envía un mensaje o arrastra música, películas, APKs y documentos directamente a esta
              ventana.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const msgDate = msg.createdAt?.toDate ? msg.createdAt.toDate() : new Date();
            const dayKey = `${msgDate.getFullYear()}-${msgDate.getMonth()}-${msgDate.getDate()}`;
            const showDateDivider = dayKey !== lastDayKey;
            lastDayKey = dayKey;

            const isMine = msg.senderId === currentUser.uid;
            const isPinned = chat.pinnedMessageId === msg.id;
            const isActiveTrack =
              msg.type === 'audio' && activeAudioTrack?.fileId === (msg.fileId || msg.id);

            return (
              <div key={msg.id} id={`chat-msg-${msg.id}`} className="space-y-2">
                {showDateDivider && (
                  <div className="flex justify-center py-2">
                    <span className="px-3 py-1 rounded-full text-[11px] font-medium bg-slate-200/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                      {formatDayLabel(msgDate)}
                    </span>
                  </div>
                )}

                <div
                  className={`group flex items-end gap-1.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  {isMine && (
                    <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 mb-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingTo(buildReplyContext(msg));
                          composerInputRef.current?.focus();
                        }}
                        title="Responder"
                        aria-label="Responder mensaje"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => (isPinned ? void onUnpinMessage() : void onPinMessage(msg))}
                        title={isPinned ? 'Desfijar' : 'Fijar mensaje'}
                        aria-label={isPinned ? 'Desfijar mensaje' : 'Fijar mensaje'}
                        className={`p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer ${
                          isPinned ? 'text-sky-500' : 'text-slate-400 hover:text-sky-500'
                        }`}
                      >
                        {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteMsg(msg)}
                        title="Borrar mensaje"
                        aria-label="Borrar mensaje"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 shadow-xs transition-all ${
                      isMine
                        ? 'bg-sky-600 text-white rounded-br-sm'
                        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-bl-sm'
                    } ${highlightedId === msg.id ? 'ring-2 ring-sky-400 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-950' : ''}`}
                  >
                    {/* Quoted Reply Block */}
                    {msg.replyToId && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(msg.replyToId)}
                        className={`w-full mb-2 pl-2.5 pr-2 py-1.5 rounded-lg border-l-2 text-left transition-colors cursor-pointer ${
                          isMine
                            ? 'bg-sky-700/60 border-white/80 hover:bg-sky-700/80'
                            : 'bg-slate-100 dark:bg-slate-800/80 border-sky-500 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                        }`}
                      >
                        <p
                          className={`text-[11px] font-semibold truncate ${
                            isMine ? 'text-white' : 'text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {msg.replyToSenderName || 'Mensaje'}
                        </p>
                        <p
                          className={`text-[11px] truncate ${
                            isMine ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {msg.replyToText || 'Mensaje citado'}
                        </p>
                      </button>
                    )}
                    {/* Image Attachment */}
                    {msg.type === 'image' && msg.fileUrl && (
                      <div className="mb-2 overflow-hidden rounded-xl bg-black/10">
                        <img
                          src={msg.fileUrl}
                          alt={msg.fileName || 'Imagen adjunta'}
                          referrerPolicy="no-referrer"
                          className="max-h-72 w-auto object-contain rounded-xl"
                        />
                      </div>
                    )}

                    {/* Video / Movie Card */}
                    {msg.type === 'video' && msg.fileUrl && (
                      <div
                        className={`mb-2 rounded-xl overflow-hidden border ${
                          isMine
                            ? 'bg-sky-700/60 border-sky-500/50'
                            : 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="relative aspect-video w-64 sm:w-80 bg-gradient-to-br from-slate-900 via-slate-950 to-sky-950 flex items-center justify-center">
                          <Film className="w-12 h-12 text-slate-700" />
                          <button
                            type="button"
                            onClick={() =>
                              onPlayVideo({
                                fileId: msg.fileId || msg.id,
                                title: msg.fileName || 'Video',
                                mimeType: msg.fileMime || 'video/mp4',
                                sizeBytes: msg.fileSizeBytes || 0,
                                streamUrl: msg.fileUrl!,
                              })
                            }
                            aria-label="Reproducir película o video"
                            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25 hover:bg-black/15 transition-colors cursor-pointer"
                          >
                            <span className="w-12 h-12 rounded-full bg-sky-500 hover:bg-sky-400 text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105">
                              <Play className="w-5 h-5 ml-0.5" />
                            </span>
                            <span className="text-[11px] font-medium text-white bg-black/60 px-2.5 py-0.5 rounded-md">
                              Ver en streaming
                            </span>
                          </button>
                        </div>
                        <div className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{msg.fileName}</p>
                            <p
                              className={`text-[11px] font-mono-tabular ${
                                isMine ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <Film className="w-3 h-3 inline mr-1" />
                              {formatBytes(msg.fileSizeBytes || 0)}
                            </p>
                          </div>
                          <a
                            href={`${msg.fileUrl}&download=1`}
                            download={msg.fileName}
                            aria-label="Descargar video"
                            className="p-1.5 rounded-lg hover:bg-black/10"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Audio / Music Player Card */}
                    {msg.type === 'audio' && msg.fileUrl && (
                      <div
                        className={`mb-1.5 p-2.5 rounded-xl flex items-center gap-3 min-w-[230px] ${
                          isMine
                            ? 'bg-sky-700/60'
                            : 'bg-slate-100 dark:bg-slate-800/80'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isActiveTrack) {
                              onToggleAudioPlay();
                            } else {
                              onPlayAudio(
                                {
                                  fileId: msg.fileId || msg.id,
                                  title: msg.fileName || 'Pista de audio',
                                  mimeType: msg.fileMime || 'audio/mpeg',
                                  sizeBytes: msg.fileSizeBytes || 0,
                                  streamUrl: msg.fileUrl!,
                                  chatId: chat.id,
                                  senderName:
                                    usersById[msg.senderId]?.displayName || currentUser.displayName,
                                },
                                chatPlaylist
                              );
                            }
                          }}
                          aria-label={
                            isActiveTrack && isAudioPlaying ? 'Pausar audio' : 'Reproducir audio'
                          }
                          className={`relative w-12 h-12 rounded-xl overflow-hidden flex items-center justify-center shrink-0 transition-transform hover:scale-[1.03] cursor-pointer ${
                            isMine
                              ? 'bg-white/20 text-white'
                              : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          <AudioArtwork
                            streamUrl={msg.fileUrl}
                            title={msg.fileName || 'Audio'}
                            iconClassName="w-5 h-5 opacity-40"
                          />
                          <span
                            className={`absolute inset-0 flex items-center justify-center transition-colors ${
                              isMine
                                ? 'bg-slate-950/35 hover:bg-slate-950/50 text-white'
                                : 'bg-slate-950/30 hover:bg-slate-950/45 text-white'
                            }`}
                          >
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center shadow-sm ${
                                isMine ? 'bg-white text-sky-600' : 'bg-sky-500 text-white'
                              }`}
                            >
                              {isActiveTrack && isAudioPlaying ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5 ml-0.5" />
                              )}
                            </span>
                          </span>
                        </button>

                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{msg.fileName}</p>
                          <div
                            className={`flex items-center gap-1.5 text-[11px] font-mono-tabular ${
                              isMine ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Music className="w-3 h-3 shrink-0" />
                            <span>{formatBytes(msg.fileSizeBytes || 0)}</span>
                            {isActiveTrack && <span>· En reproducción</span>}
                          </div>
                        </div>

                        <a
                          href={`${msg.fileUrl}&download=1`}
                          download={msg.fileName}
                          aria-label="Descargar audio"
                          className="p-1.5 rounded-lg hover:bg-black/10 shrink-0"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    )}

                    {/* Generic File Card (ZIP, APK, PDF, etc.) */}
                    {msg.type === 'file' && msg.fileUrl && (
                      <div
                        className={`mb-1.5 p-2.5 rounded-xl flex items-center gap-3 min-w-[220px] ${
                          isMine
                            ? 'bg-sky-700/60'
                            : 'bg-slate-100 dark:bg-slate-800/80'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isMine
                              ? 'bg-white/20 text-white'
                              : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          {renderFileIcon(msg.fileName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{msg.fileName}</p>
                          <p
                            className={`text-[11px] font-mono-tabular ${
                              isMine ? 'text-sky-100' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {getFileExtension(msg.fileName)} · {formatBytes(msg.fileSizeBytes || 0)}
                          </p>
                        </div>
                        <a
                          href={`${msg.fileUrl}&download=1`}
                          download={msg.fileName}
                          aria-label="Descargar archivo"
                          className="p-1.5 rounded-lg hover:bg-black/10 shrink-0"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      </div>
                    )}

                    {/* Text Caption / Body */}
                    {msg.text && (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>
                    )}

                    {/* Footer Timestamp + Double-Check Receipt */}
                    <div
                      className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-tabular ${
                        isMine ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <span>{formatMessageTime(msg)}</span>
                      {isPinned && <Pin className="w-3 h-3 opacity-80" />}
                      {isMine &&
                        (msg.isRead || isSaved ? (
                          <CheckCheck className="w-3.5 h-3.5 text-white" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-sky-200/80" />
                        ))}
                    </div>
                  </div>

                  {!isMine && (
                    <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 mb-1">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingTo(buildReplyContext(msg));
                          composerInputRef.current?.focus();
                        }}
                        title="Responder"
                        aria-label="Responder mensaje"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-sky-500 hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => (isPinned ? void onUnpinMessage() : void onPinMessage(msg))}
                        title={isPinned ? 'Desfijar' : 'Fijar mensaje'}
                        aria-label={isPinned ? 'Desfijar mensaje' : 'Fijar mensaje'}
                        className={`p-1.5 rounded-lg hover:bg-white/80 dark:hover:bg-slate-800 cursor-pointer ${
                          isPinned ? 'text-sky-500' : 'text-slate-400 hover:text-sky-500'
                        }`}
                      >
                        {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Active Upload Progress Bars */}
        {uploadTasks
          .filter((t) => t.chatId === chat.id)
          .map((task) => (
            <div key={task.localId} className="flex justify-end">
              <div className="w-72 sm:w-80 rounded-2xl rounded-br-sm bg-sky-700 text-white p-3 space-y-2 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{task.fileName}</span>
                  <span className="text-[11px] font-mono-tabular shrink-0">
                    {task.status === 'error'
                      ? 'Error'
                      : task.status === 'assembling'
                        ? 'Procesando...'
                        : `${task.progressPct}%`}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-sky-900 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      task.status === 'error' ? 'bg-rose-400' : 'bg-white'
                    }`}
                    style={{ width: `${task.progressPct}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono-tabular text-sky-100">
                  {task.status === 'error'
                    ? task.errorMessage
                    : `${formatBytes(task.uploadedBytes)} / ${formatBytes(task.sizeBytes)}`}
                </p>
              </div>
            </div>
          ))}

        <div ref={endOfMessagesRef} />
      </div>

      {/* Reply Preview Bar */}
      {replyingTo && (
        <div className="relative z-20 px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Reply className="w-4 h-4 text-sky-500 shrink-0" />
            <div className="border-l-2 border-sky-500 pl-2.5 min-w-0">
              <p className="text-xs font-semibold text-sky-600 dark:text-sky-400 truncate">
                Respondiendo a {replyingTo.replyToSenderName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {replyingTo.replyToText}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            aria-label="Cancelar respuesta"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="relative z-20 px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-end gap-2.5"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={async (e) => {
            if (e.target.files && e.target.files.length > 0) {
              const selected = Array.from(e.target.files);
              e.target.value = '';
              const replySnapshot = replyingTo;
              setReplyingTo(null);
              await onUploadFiles(selected, draft.trim(), replySnapshot);
              setDraft('');
            }
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Adjuntar archivos, música o películas"
          aria-label="Adjuntar archivo"
          className="p-2.5 rounded-xl text-slate-500 hover:text-sky-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        <textarea
          ref={composerInputRef}
          rows={1}
          maxLength={BLUEPRINT_LIMITS.MESSAGE_TEXT_MAX}
          value={draft}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Escribe un mensaje o arrastra cualquier archivo..."
          className="flex-1 max-h-32 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-sky-500"
        />

        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="Enviar mensaje"
          className="p-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white disabled:opacity-40 transition-colors cursor-pointer shrink-0"
        >
          <Send className="w-5 h-5" />
        </button>
      </form>

      {/* Delete Confirmation Modal */}
      {pendingDeleteMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              ¿Eliminar este mensaje?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              El mensaje se borrará permanentemente de la conversación.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDeleteMsg(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  const target = pendingDeleteMsg;
                  setDeleting(true);
                  try {
                    await onDeleteMessage(target);
                    setPendingDeleteMsg(null);
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Eliminando...' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

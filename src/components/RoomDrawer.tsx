import {
  Check,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Play,
  Settings,
  UserCheck,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { approveJoinRequest, rejectJoinRequest } from '../lib/roomService';
import {
  formatBytes,
  type AudioTrack,
  type Room,
  type RoomJoinRequest,
  type RoomMember,
  type RoomMessage,
  type VideoMediaItem,
} from '../types/telecatan';
import { AudioArtwork } from './AudioArtwork';
import { Avatar } from './Avatar';

interface RoomDrawerProps {
  room: Room;
  isAdmin: boolean;
  members: RoomMember[];
  joinRequests: RoomJoinRequest[];
  messages: RoomMessage[];
  onClose: () => void;
  onOpenEdit: () => void;
  onPlayAudio: (track: AudioTrack) => void;
  onPlayVideo: (video: VideoMediaItem) => void;
}

type RoomDrawerTab = 'requests' | 'media' | 'audio' | 'files';

export function RoomDrawer({
  room,
  isAdmin,
  members,
  joinRequests,
  messages,
  onClose,
  onOpenEdit,
  onPlayAudio,
  onPlayVideo,
}: RoomDrawerProps) {
  const pendingRequests = joinRequests.filter((r) => r.status === 'pending');
  const [tab, setTab] = useState<RoomDrawerTab>(
    isAdmin && pendingRequests.length > 0 ? 'requests' : 'media'
  );
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const visualMedia = messages.filter(
    (m) => (m.type === 'video' || m.type === 'image') && m.fileUrl
  );
  const audioList = messages.filter((m) => m.type === 'audio' && m.fileUrl);
  const fileList = messages.filter((m) => m.type === 'file' && m.fileUrl);

  const handleApprove = async (req: RoomJoinRequest) => {
    setBusyUid(req.uid);
    try {
      await approveJoinRequest(req);
    } finally {
      setBusyUid(null);
    }
  };

  const handleReject = async (req: RoomJoinRequest) => {
    setBusyUid(req.uid);
    try {
      await rejectJoinRequest(req);
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <aside className="w-80 shrink-0 h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          {room.kind === 'channel' ? 'Detalles del canal' : 'Detalles del grupo'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar panel"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Room Summary */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center gap-3.5">
          <Avatar name={room.title} photoURL={room.avatarUrl} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {room.title}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              {room.kind === 'channel' ? 'Canal' : 'Grupo'} · {room.memberCount}{' '}
              {room.memberCount === 1 ? 'miembro' : 'miembros'}
            </p>
          </div>
        </div>
        {room.description && (
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {room.description}
          </p>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={onOpenEdit}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Editar nombre o foto</span>
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <div
          className={`grid gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70 ${
            isAdmin ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {isAdmin && (
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`px-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === 'requests'
                  ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Altas ({pendingRequests.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('media')}
            className={`px-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'media'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Videos ({visualMedia.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audio')}
            className={`px-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'audio'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Música ({audioList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`px-1.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'files'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Docs ({fileList.length})
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {tab === 'requests' && isAdmin && (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="px-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Solicitudes pendientes ({pendingRequests.length})
              </p>
              {pendingRequests.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  No hay solicitudes pendientes por aprobar.
                </p>
              ) : (
                pendingRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 space-y-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar name={req.displayName} photoURL={req.photoURL} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {req.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                          @{req.username}
                        </p>
                      </div>
                    </div>

                    {req.note && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 italic">
                        &ldquo;{req.note}&rdquo;
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busyUid === req.uid}
                        onClick={() => handleApprove(req)}
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Aprobar</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyUid === req.uid}
                        onClick={() => handleReject(req)}
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-rose-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Rechazar</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="px-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" />
                <span>Miembros aprobados ({members.length})</span>
              </p>
              {members.map((m) => (
                <div
                  key={m.uid}
                  className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg"
                >
                  <Avatar name={m.displayName} photoURL={m.photoURL} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                      {m.displayName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      @{m.username} · {m.role === 'admin' ? 'Admin' : 'Miembro'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'media' &&
          (visualMedia.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              No hay videos ni imágenes todavía.
            </p>
          ) : (
            visualMedia.map((m) => (
              <div
                key={m.id}
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-lg bg-sky-500/15 text-sky-500 flex items-center justify-center shrink-0">
                  {m.type === 'video' ? (
                    <Film className="w-5 h-5" />
                  ) : (
                    <ImageIcon className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                    {m.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    {formatBytes(m.fileSizeBytes || 0)}
                  </p>
                </div>
                {m.type === 'video' ? (
                  <button
                    type="button"
                    onClick={() =>
                      onPlayVideo({
                        fileId: m.fileId || m.id,
                        title: m.fileName || 'Video',
                        mimeType: m.fileMime || 'video/mp4',
                        sizeBytes: m.fileSizeBytes || 0,
                        streamUrl: m.fileUrl!,
                      })
                    }
                    className="p-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-white cursor-pointer"
                    aria-label="Reproducir video"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <a
                    href={`${m.fileUrl}&download=1`}
                    download={m.fileName}
                    className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    aria-label="Descargar imagen"
                  >
                    <Download className="w-4 h-4" />
                  </a>
                )}
              </div>
            ))
          ))}

        {tab === 'audio' &&
          (audioList.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              No hay música compartida todavía.
            </p>
          ) : (
            audioList.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  onPlayAudio({
                    fileId: m.fileId || m.id,
                    title: m.fileName || 'Pista de audio',
                    mimeType: m.fileMime || 'audio/mpeg',
                    sizeBytes: m.fileSizeBytes || 0,
                    streamUrl: m.fileUrl!,
                    chatId: room.id,
                    senderName: m.senderName,
                  })
                }
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-center gap-3 hover:border-sky-500/50 text-left transition-colors cursor-pointer"
              >
                <div className="w-10 h-10 rounded-lg bg-sky-500 text-white overflow-hidden flex items-center justify-center shrink-0">
                  <AudioArtwork
                    streamUrl={m.fileUrl!}
                    title={m.fileName || 'Pista de audio'}
                    iconClassName="w-4 h-4"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                    {m.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    {formatBytes(m.fileSizeBytes || 0)}
                  </p>
                </div>
              </button>
            ))
          ))}

        {tab === 'files' &&
          (fileList.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              No hay documentos, ZIP ni APK todavía.
            </p>
          ) : (
            fileList.map((m) => (
              <div
                key={m.id}
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
                    {m.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    {formatBytes(m.fileSizeBytes || 0)}
                  </p>
                </div>
                <a
                  href={`${m.fileUrl}&download=1`}
                  download={m.fileName}
                  className="p-2 rounded-lg text-slate-500 hover:text-sky-500"
                  aria-label="Descargar archivo"
                >
                  <Download className="w-4 h-4" />
                </a>
              </div>
            ))
          ))}
      </div>
    </aside>
  );
}

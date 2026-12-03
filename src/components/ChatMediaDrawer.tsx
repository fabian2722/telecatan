import { Download, FileText, Film, Image as ImageIcon, Play, X } from 'lucide-react';
import { useState } from 'react';
import {
  formatBytes,
  type AudioTrack,
  type ChatMessage,
  type UserPublic,
  type VideoMediaItem,
} from '../types/telecatan';
import { AudioArtwork } from './AudioArtwork';
import { Avatar } from './Avatar';

interface ChatMediaDrawerProps {
  peer: UserPublic | null;
  isSaved: boolean;
  isOnline: boolean;
  messages: ChatMessage[];
  usersById: Record<string, UserPublic>;
  onClose: () => void;
  onPlayAudio: (track: AudioTrack) => void;
  onPlayVideo: (video: VideoMediaItem) => void;
}

type DrawerTab = 'media' | 'audio' | 'files';

export function ChatMediaDrawer({
  peer,
  isSaved,
  isOnline,
  messages,
  usersById,
  onClose,
  onPlayAudio,
  onPlayVideo,
}: ChatMediaDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('media');

  const visualMedia = messages.filter(
    (m) => (m.type === 'video' || m.type === 'image') && m.fileUrl
  );
  const audioList = messages.filter((m) => m.type === 'audio' && m.fileUrl);
  const fileList = messages.filter((m) => m.type === 'file' && m.fileUrl);

  return (
    <aside className="w-80 shrink-0 h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          {isSaved ? 'Nube personal' : 'Información y archivos'}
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

      {/* Contact Info Summary */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3.5">
        <Avatar
          name={isSaved ? 'Mensajes guardados' : peer?.displayName || 'Usuario'}
          photoURL={peer?.photoURL}
          isOnline={isOnline}
          isSaved={isSaved}
          size="md"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {isSaved ? 'Mensajes guardados' : peer?.displayName || 'Usuario'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {isSaved
              ? 'Almacenamiento privado persistente'
              : `@${peer?.username || 'usuario'} · ${isOnline ? 'en línea' : 'desconectado'}`}
          </p>
          {!isSaved && peer?.bio && (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
              {peer.bio}
            </p>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/70">
          {(
            [
              { id: 'media', label: `Videos (${visualMedia.length})` },
              { id: 'audio', label: `Música (${audioList.length})` },
              { id: 'files', label: `Docs (${fileList.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-2 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drawer Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {tab === 'media' &&
          (visualMedia.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              No hay videos ni imágenes en este chat.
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
              No hay pistas de audio en este chat.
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
                    chatId: m.chatId,
                    senderName: usersById[m.senderId]?.displayName || 'Contacto',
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
              No hay documentos, ZIP ni APK compartidos.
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

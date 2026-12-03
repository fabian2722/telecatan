import { Check, Link2, Megaphone, Upload, Users, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { createRoom, generateNewRoomId, updateRoomDetails } from '../lib/roomService';
import { uploadFileInChunks } from '../lib/uploader';
import {
  BLUEPRINT_LIMITS,
  type Room,
  type RoomKind,
  type UserPublic,
} from '../types/telecatan';
import { Avatar } from './Avatar';

interface RoomModalProps {
  currentUser: UserPublic;
  editingRoom?: Room | null;
  onClose: () => void;
  onSaved: (roomId: string) => void;
}

export function RoomModal({
  currentUser,
  editingRoom,
  onClose,
  onSaved,
}: RoomModalProps) {
  const isEditing = Boolean(editingRoom);
  const preallocatedRoomId = useMemo(
    () => editingRoom?.id || generateNewRoomId(),
    [editingRoom?.id]
  );

  const [kind, setKind] = useState<RoomKind>(editingRoom?.kind || 'group');
  const [title, setTitle] = useState(editingRoom?.title || '');
  const [description, setDescription] = useState(editingRoom?.description || '');
  const [avatarUrl, setAvatarUrl] = useState(editingRoom?.avatarUrl || '');
  const [avatarMode, setAvatarMode] = useState<'url' | 'file'>('url');
  const [isDiscoverable, setIsDiscoverable] = useState(
    editingRoom ? editingRoom.isDiscoverable : true
  );

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Selecciona una imagen válida (PNG, JPG, WebP o GIF).');
      return;
    }

    setError(null);
    setUploadingAvatar(true);
    setUploadPct(0);
    try {
      const res = await uploadFileInChunks(file, preallocatedRoomId, (_up, _tot, pct) => {
        setUploadPct(pct);
      });
      setAvatarUrl(res.streamUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error subiendo la foto de perfil.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(false);

    try {
      if (editingRoom) {
        await updateRoomDetails(editingRoom.id, {
          title,
          description,
          avatarUrl,
          isDiscoverable,
        });
        setSavedNotice(true);
        setTimeout(() => {
          onSaved(editingRoom.id);
        }, 450);
      } else {
        const created = await createRoom(currentUser, {
          roomId: preallocatedRoomId,
          kind,
          title,
          description,
          avatarUrl,
          isDiscoverable,
        });
        onSaved(created.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            {isEditing
              ? editingRoom?.kind === 'channel'
                ? 'Editar canal'
                : 'Editar grupo'
              : 'Crear canal o grupo'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[85vh] overflow-y-auto">
          {/* Type Selector (Create mode) */}
          {!isEditing && (
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setKind('group')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  kind === 'group'
                    ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Grupo</span>
              </button>
              <button
                type="button"
                onClick={() => setKind('channel')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  kind === 'channel'
                    ? 'bg-white dark:bg-slate-900 text-sky-600 dark:text-sky-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Megaphone className="w-4 h-4" />
                <span>Canal</span>
              </button>
            </div>
          )}

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {kind === 'channel'
              ? 'En un canal solo tú (administrador) subes archivos, música o películas. Los miembros aprobados pueden ver y reproducir todo.'
              : 'En un grupo todos los miembros aprobados por ti pueden chatear y subir archivos.'}
          </p>

          {/* Avatar Preview + URL/File Selector */}
          <div className="space-y-3">
            <div className="flex items-center gap-4">
              <Avatar
                name={title || (kind === 'channel' ? 'Canal' : 'Grupo')}
                photoURL={avatarUrl}
                size="lg"
              />
              <div className="flex-1 space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Foto de perfil del {kind === 'channel' ? 'canal' : 'grupo'}
                </p>
                <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
                  <button
                    type="button"
                    onClick={() => setAvatarMode('url')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      avatarMode === 'url'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Por URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvatarMode('file')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      avatarMode === 'file'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Archivo</span>
                  </button>
                </div>
              </div>
            </div>

            {avatarMode === 'url' ? (
              <input
                type="url"
                maxLength={BLUEPRINT_LIMITS.PHOTO_URL_MAX}
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://ejemplo.com/imagen.jpg"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            ) : (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarFileChange}
                />
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-sky-500" />
                  <span>
                    {uploadingAvatar
                      ? `Subiendo imagen (${uploadPct}%)...`
                      : 'Seleccionar imagen desde tu dispositivo'}
                  </span>
                </button>
                {uploadingAvatar && (
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-500 transition-all duration-150"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>Cambios guardados.</span>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Nombre del {kind === 'channel' ? 'canal' : 'grupo'}
              </label>
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.ROOM_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === 'channel' ? 'Ej. Cine y Películas HD' : 'Ej. Música y Archivos'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Descripción
              </label>
              <textarea
                rows={2}
                maxLength={BLUEPRINT_LIMITS.ROOM_DESC_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe qué archivos o temas se comparten aquí..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Visible en el buscador (requiere aprobación del admin para unirse)
              </span>
              <input
                type="checkbox"
                checked={isDiscoverable}
                onChange={(e) => setIsDiscoverable(e.target.checked)}
                className="w-4 h-4 accent-sky-500 rounded"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || uploadingAvatar}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-sky-500 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Guardando...'
                : isEditing
                  ? 'Guardar cambios'
                  : kind === 'channel'
                    ? 'Crear canal'
                    : 'Crear grupo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

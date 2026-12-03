import { Check, HardDrive, Link2, LogOut, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { updateUserProfile } from '../lib/chatService';
import { uploadFileInChunks } from '../lib/uploader';
import {
  BLUEPRINT_LIMITS,
  formatBytes,
  type UserPrivate,
  type UserPublic,
} from '../types/telecatan';
import { Avatar } from './Avatar';

interface ProfileModalProps {
  publicProfile: UserPublic;
  privateProfile: UserPrivate | null;
  onClose: () => void;
  onSignOut: () => void;
}

export function ProfileModal({
  publicProfile,
  privateProfile,
  onClose,
  onSignOut,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(publicProfile.displayName);
  const [username, setUsername] = useState(publicProfile.username);
  const [bio, setBio] = useState(publicProfile.bio);
  const [photoURL, setPhotoURL] = useState(publicProfile.photoURL);
  const [photoMode, setPhotoMode] = useState<'url' | 'file'>('url');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  const [isDiscoverable, setIsDiscoverable] = useState(publicProfile.isDiscoverable);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Selecciona una imagen válida (PNG, JPG, WebP o GIF).');
      return;
    }

    setError(null);
    setUploadingPhoto(true);
    setUploadPct(0);
    try {
      const res = await uploadFileInChunks(file, `saved_${publicProfile.uid}`, (_u, _t, pct) => {
        setUploadPct(pct);
      });
      setPhotoURL(res.streamUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la imagen.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      await updateUserProfile(publicProfile.uid, publicProfile.username, {
        displayName,
        username,
        bio,
        photoURL,
        isDiscoverable,
      });
      setSavedNotice(true);
      setTimeout(() => {
        onClose();
      }, 600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Perfil de Telecatan
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar perfil"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[85vh] overflow-y-auto">
          <div className="flex items-center gap-4">
            <Avatar
              name={displayName || publicProfile.displayName}
              photoURL={photoURL}
              isOnline={true}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {publicProfile.displayName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {privateProfile?.email || 'Cuenta Google verificada'}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                <HardDrive className="w-3.5 h-3.5 text-sky-500" />
                <span>Almacenamiento usado: {formatBytes(privateProfile?.storageUsedBytes || 0)}</span>
              </div>
            </div>
          </div>

          {/* Photo URL or File Upload */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Foto de perfil
              </span>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1">
                <button
                  type="button"
                  onClick={() => setPhotoMode('url')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    photoMode === 'url'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Link2 className="w-3 h-3" />
                  <span>URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoMode('file')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    photoMode === 'file'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Upload className="w-3 h-3" />
                  <span>Archivo</span>
                </button>
              </div>
            </div>

            {photoMode === 'url' ? (
              <input
                type="url"
                maxLength={BLUEPRINT_LIMITS.PHOTO_URL_MAX}
                value={photoURL}
                onChange={(e) => setPhotoURL(e.target.value)}
                placeholder="https://..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            ) : (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoFileChange}
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {uploadingPhoto
                    ? `Subiendo foto (${uploadPct}%)...`
                    : 'Subir foto desde mi dispositivo'}
                </button>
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
              <span>Perfil guardado correctamente.</span>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Nombre visible
              </label>
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Nombre de usuario (@username único)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">
                  @
                </span>
                <input
                  type="text"
                  required
                  minLength={BLUEPRINT_LIMITS.USERNAME_MIN}
                  maxLength={BLUEPRINT_LIMITS.USERNAME_MAX}
                  value={username}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Biografía
              </label>
              <textarea
                rows={2}
                maxLength={BLUEPRINT_LIMITS.BIO_MAX}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Cuéntale a tus contactos sobre ti..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
              <span className="text-xs text-slate-600 dark:text-slate-300">
                Permitir que otros usuarios me encuentren en el buscador global
              </span>
              <input
                type="checkbox"
                checked={isDiscoverable}
                onChange={(e) => setIsDiscoverable(e.target.checked)}
                className="w-4 h-4 accent-sky-500 rounded"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Cerrar sesión</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || uploadingPhoto}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-sky-500 hover:bg-sky-400 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

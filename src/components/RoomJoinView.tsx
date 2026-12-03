import { ArrowLeft, Clock, Megaphone, ShieldCheck, Users, XCircle } from 'lucide-react';
import { useState } from 'react';
import { requestToJoinRoom } from '../lib/roomService';
import {
  BLUEPRINT_LIMITS,
  type Room,
  type RoomJoinRequest,
  type UserPublic,
} from '../types/telecatan';
import { Avatar } from './Avatar';

interface RoomJoinViewProps {
  room: Room;
  currentUser: UserPublic;
  existingRequest: RoomJoinRequest | null;
  onBackMobile: () => void;
}

export function RoomJoinView({
  room,
  currentUser,
  existingRequest,
  onBackMobile,
}: RoomJoinViewProps) {
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await requestToJoinRoom(room, currentUser, note);
      setNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="flex-1 h-full flex flex-col bg-slate-50 dark:bg-slate-950">
      <header className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        <button
          type="button"
          onClick={onBackMobile}
          aria-label="Volver"
          className="md:hidden p-2 -ml-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          Acceso con aprobación del administrador
        </span>
      </header>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-sm">
          <div className="flex items-center gap-4">
            <Avatar name={room.title} photoURL={room.avatarUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 text-xs font-medium">
                {room.kind === 'channel' ? (
                  <Megaphone className="w-3.5 h-3.5" />
                ) : (
                  <Users className="w-3.5 h-3.5" />
                )}
                <span>{room.kind === 'channel' ? 'Canal privado' : 'Grupo privado'}</span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white truncate">
                {room.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                {room.memberCount} {room.memberCount === 1 ? 'miembro' : 'miembros'}
              </p>
            </div>
          </div>

          {room.description && (
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {room.description}
            </p>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          {existingRequest?.status === 'pending' ? (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex items-start gap-3">
              <Clock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Solicitud enviada · Esperando aprobación
                </p>
                <p className="text-xs text-amber-700 dark:text-amber-300/80 leading-relaxed">
                  El administrador revisará tu solicitud. En cuanto te apruebe, podrás acceder al{' '}
                  {room.kind === 'channel' ? 'canal' : 'grupo'} y ver todos los archivos.
                </p>
              </div>
            </div>
          ) : existingRequest?.status === 'rejected' ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 flex items-start gap-3">
              <XCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-rose-900 dark:text-rose-200">
                  Solicitud rechazada por el administrador
                </p>
                <p className="text-xs text-rose-700 dark:text-rose-300/80">
                  No tienes permiso para unirte a este{' '}
                  {room.kind === 'channel' ? 'canal' : 'grupo'}.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleRequest} className="space-y-4">
              <div className="flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                <span>
                  Este {room.kind === 'channel' ? 'canal' : 'grupo'} requiere aprobación del
                  administrador antes de entrar y acceder a los archivos.
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Mensaje opcional para el administrador
                </label>
                <input
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.JOIN_NOTE_MAX}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Hola, me gustaría unirme para ver los archivos..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Enviando solicitud...' : 'Solicitar unirse'}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

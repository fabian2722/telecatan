import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { Cloud, Film, Lock, MessageSquare, Music, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { auth, googleProvider } from '../lib/firebase';

function formatAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.';

  if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
    return 'Cerraste la ventana de Google antes de completar el acceso.';
  }
  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return 'Este dominio aún no está autorizado en Firebase Authentication.';
  }
  if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
    return 'Error de conexión o cookies bloqueadas. Abre el enlace en Chrome o Safari.';
  }
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'El navegador bloqueó la ventana emergente. Usa el botón de redirección abajo.';
  }
  return msg;
}

export function AuthView() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getRedirectResult(auth).catch((err) => {
      if (active) {
        setError(formatAuthError(err));
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleRedirect = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      setError(formatAuthError(err));
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/web-storage-unsupported'
      ) {
        await handleGoogleRedirect();
        return;
      }
      setError(formatAuthError(err));
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-slate-100 grid lg:grid-cols-12 items-stretch">
      {/* Left Brand & Architecture Canvas */}
      <div className="relative lg:col-span-7 flex flex-col justify-between p-8 sm:p-12 lg:p-16 overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-800/80">
        <img
          src="/src/assets/images/telecatan_ambient_backdrop_1796252923791.jpg"
          alt="Fondo arquitectónico Telecatan"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/60" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-500 flex items-center justify-center text-white">
            <Send className="w-5 h-5 -ml-0.5" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-white">
            Telecatan
          </span>
        </div>

        <div className="relative z-10 max-w-xl my-12 lg:my-0 space-y-6">
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1] [text-wrap:balance]">
            Mensajería en tiempo real y streaming directo en tu nube.
          </h1>
          <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-lg">
            Chatea al instante con confirmaciones de lectura, reproduce películas en streaming
            por rangos HTTP y escucha música en segundo plano sin perder ningún archivo.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-4">
            <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 text-sm font-semibold">
                <MessageSquare className="w-4 h-4" />
                <span>Chat instantáneo</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                WebSockets, estado en línea real, doble check de lectura y búsqueda por @username.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 text-sm font-semibold">
                <Film className="w-4 h-4" />
                <span>Cine y música integrada</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Streaming MP4/MKV con PiP y velocidad ajustable, más reproductor flotante MP3/WAV.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 text-sm font-semibold">
                <Cloud className="w-4 h-4" />
                <span>Nube persistente</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Subida por fragmentos Drag & Drop para APK, ZIP, documentos y archivos pesados.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-900/75 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-sky-400 text-sm font-semibold">
                <Music className="w-4 h-4" />
                <span>Audio en segundo plano</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Cambia de conversación sin interrumpir la lista de reproducción de tus chats.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-slate-400">
          <Lock className="w-3.5 h-3.5 text-slate-500" />
          <span>Autenticación verificada con Google OAuth y reglas aisladas en Firestore</span>
        </div>
      </div>

      {/* Right Sign-In Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-8 sm:p-12 bg-slate-950">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-semibold text-white">
              Inicia sesión en Telecatan
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Usa tu cuenta de Google para crear tu perfil automático con @username único y
              sincronizar tus chats en cualquier dispositivo.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800 text-xs text-rose-200 leading-relaxed">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 font-semibold text-sm transition-all disabled:opacity-60 cursor-pointer"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{loading ? 'Conectando con Google...' : 'Continuar con Google'}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleRedirect}
            className="w-full py-2 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors disabled:opacity-50 cursor-pointer"
          >
            ¿Usas celular o no abre la ventana? Iniciar por redirección
          </button>

          <p className="text-xs text-slate-500 leading-relaxed">
            Tu sesión permanece activa al recargar la página. Podrás editar tu @username y
            biografía inmediatamente después de entrar.
          </p>
        </div>
      </div>
    </div>
  );
}

import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import 'dotenv/config';

const execFileAsync = promisify(execFile);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface FileMeta {
  fileId: string;
  ownerId: string;
  chatId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  accessToken: string;
  createdAt: string;
  fastStart?: boolean;
  compatReady?: boolean;
  hasCover?: boolean;
  coverChecked?: boolean;
}

interface UploadSession {
  uploadId: string;
  fileId: string;
  ownerId: string;
  chatId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  accessToken: string;
  createdAt: string;
}

const PORT = 3000;
const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks (well below Cloud Run 32 MB request cap)
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, 'utf-8')
);

const STORAGE_ROOT = process.env.TELECATAN_STORAGE_DIR
  ? path.resolve(process.env.TELECATAN_STORAGE_DIR)
  : path.resolve(os.tmpdir(), 'telecatan-storage');
const FILES_DIR = path.resolve(STORAGE_ROOT, 'files');
const META_DIR = path.resolve(STORAGE_ROOT, 'meta');
const TMP_DIR = path.resolve(STORAGE_ROOT, 'tmp');

fs.mkdirSync(FILES_DIR, { recursive: true });
fs.mkdirSync(META_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

function resolveSafeChild(baseDir: string, fileName: string): string {
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid path traversal attempt');
  }
  return resolved;
}

function sanitizeFileName(name: string): string {
  const base = path.basename(name || 'archivo').replace(/[\r\n\0/\\]/g, '_').trim();
  return base.slice(0, 220) || 'archivo';
}

function inferMimeType(fileName: string, clientMime?: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const extMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.pdf': 'application/pdf',
    '.zip': 'application/zip',
    '.apk': 'application/vnd.android.package-archive',
  };
  if (extMap[ext]) return extMap[ext];
  if (clientMime && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(clientMime)) {
    return clientMime;
  }
  return 'application/octet-stream';
}

// --- Firebase ID Token Verification via Google SecureToken public x509 certs ---
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlToBuffer(signatureB64);
  if (!verifier.verify(cert, signature)) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing subject uid');
  }

  return {
    uid: payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified),
  };
}

async function authenticateRequest(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'No autorizado' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'Correo no verificado' });
      return;
    }
    (req as express.Request & { user?: VerifiedFirebaseUser }).user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado' });
  }
}

function getReqUser(req: express.Request): VerifiedFirebaseUser {
  const u = (req as express.Request & { user?: VerifiedFirebaseUser }).user;
  if (!u) throw new Error('Unauthenticated');
  return u;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 1e6,
  });

  // --- Socket.io Presence & Real-Time Events ---
  const onlineSockets = new Map<string, Set<string>>();

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') {
        next(new Error('Unauthorized'));
        return;
      }
      const user = await verifyFirebaseIdToken(token);
      socket.data.uid = user.uid;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const uid = String(socket.data.uid);
    socket.join(`user:${uid}`);

    const existingSet = onlineSockets.get(uid) || new Set<string>();
    const wasOffline = existingSet.size === 0;
    existingSet.add(socket.id);
    onlineSockets.set(uid, existingSet);

    if (wasOffline) {
      io.emit('presence:update', { uid, isOnline: true, lastSeen: Date.now() });
    }

    socket.emit('presence:snapshot', Array.from(onlineSockets.keys()));

    socket.on('typing:state', (payload: { chatId?: string; toUid?: string; isTyping?: boolean }) => {
      if (!payload || typeof payload.chatId !== 'string' || typeof payload.toUid !== 'string') return;
      io.to(`user:${payload.toUid}`).emit('typing:update', {
        chatId: payload.chatId,
        fromUid: uid,
        isTyping: Boolean(payload.isTyping),
      });
    });

    socket.on('message:ping', (payload: { chatId?: string; toUid?: string; messageId?: string }) => {
      if (!payload || typeof payload.chatId !== 'string' || typeof payload.toUid !== 'string') return;
      io.to(`user:${payload.toUid}`).emit('message:notify', {
        chatId: payload.chatId,
        fromUid: uid,
        messageId: typeof payload.messageId === 'string' ? payload.messageId : '',
      });
    });

    socket.on('disconnect', () => {
      const set = onlineSockets.get(uid);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineSockets.delete(uid);
          io.emit('presence:update', { uid, isOnline: false, lastSeen: Date.now() });
        }
      }
    });
  });

  // --- API Routes ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'telecatan' });
  });

  app.post('/api/upload/init', authenticateRequest, express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const user = getReqUser(req);
      const { fileName, mimeType, sizeBytes, chatId } = req.body as {
        fileName?: string;
        mimeType?: string;
        sizeBytes?: number;
        chatId?: string;
      };

      if (!fileName || typeof fileName !== 'string') {
        res.status(400).json({ error: 'Nombre de archivo requerido' });
        return;
      }
      if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
        res.status(400).json({ error: 'Tamaño inválido' });
        return;
      }
      if (!chatId || typeof chatId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(chatId)) {
        res.status(400).json({ error: 'Chat inválido' });
        return;
      }

      const uploadId = crypto.randomBytes(16).toString('hex');
      const fileId = crypto.randomBytes(16).toString('hex');
      const accessToken = crypto.randomBytes(24).toString('hex');
      const cleanName = sanitizeFileName(fileName);
      const resolvedMime = inferMimeType(cleanName, mimeType);

      const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
      await fsp.mkdir(sessionDir, { recursive: true });

      const session: UploadSession = {
        uploadId,
        fileId,
        ownerId: user.uid,
        chatId,
        originalName: cleanName,
        mimeType: resolvedMime,
        sizeBytes,
        accessToken,
        createdAt: new Date().toISOString(),
      };
      await fsp.writeFile(
        resolveSafeChild(sessionDir, 'session.json'),
        JSON.stringify(session),
        'utf-8'
      );

      res.json({
        uploadId,
        fileId,
        chunkSize: CHUNK_SIZE,
      });
    } catch {
      res.status(500).json({ error: 'Error al inicializar subida' });
    }
  });

  app.put(
    '/api/upload/:uploadId/chunk',
    authenticateRequest,
    express.raw({ type: 'application/octet-stream', limit: '6mb' }),
    async (req, res) => {
      try {
        const user = getReqUser(req);
        const { uploadId } = req.params;
        const indexParam = String(req.query.index ?? '');
        if (!SAFE_ID_REGEX.test(uploadId) || !/^\d{1,6}$/.test(indexParam)) {
          res.status(400).json({ error: 'Parámetros de fragmento inválidos' });
          return;
        }
        const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
        const sessionRaw = await fsp.readFile(resolveSafeChild(sessionDir, 'session.json'), 'utf-8');
        const session = JSON.parse(sessionRaw) as UploadSession;
        if (session.ownerId !== user.uid) {
          res.status(403).json({ error: 'Acceso denegado' });
          return;
        }

        const chunkBuf = req.body as Buffer;
        if (!Buffer.isBuffer(chunkBuf)) {
          res.status(400).json({ error: 'Cuerpo binario requerido' });
          return;
        }
        const partFile = resolveSafeChild(sessionDir, `${indexParam.padStart(6, '0')}.part`);
        await fsp.writeFile(partFile, chunkBuf);
        res.json({ ok: true, index: Number(indexParam), bytes: chunkBuf.length });
      } catch {
        res.status(500).json({ error: 'Error al guardar fragmento' });
      }
    }
  );

  app.post(
    '/api/upload/:uploadId/complete',
    authenticateRequest,
    express.json({ limit: '4kb' }),
    async (req, res) => {
      try {
        const user = getReqUser(req);
        const { uploadId } = req.params;
        const totalChunks = Number((req.body as { totalChunks?: number })?.totalChunks ?? 0);
        if (!SAFE_ID_REGEX.test(uploadId) || !Number.isInteger(totalChunks) || totalChunks < 1) {
          res.status(400).json({ error: 'Parámetros de finalización inválidos' });
          return;
        }

        const sessionDir = resolveSafeChild(TMP_DIR, uploadId);
        const sessionRaw = await fsp.readFile(resolveSafeChild(sessionDir, 'session.json'), 'utf-8');
        const session = JSON.parse(sessionRaw) as UploadSession;
        if (session.ownerId !== user.uid) {
          res.status(403).json({ error: 'Acceso denegado' });
          return;
        }

        const destFile = resolveSafeChild(FILES_DIR, `${session.fileId}.bin`);
        const fh = await fsp.open(destFile, 'w');
        let actualSize = 0;

        try {
          for (let i = 0; i < totalChunks; i++) {
            const partPath = resolveSafeChild(sessionDir, `${String(i).padStart(6, '0')}.part`);
            const data = await fsp.readFile(partPath);
            let offset = 0;
            while (offset < data.length) {
              const { bytesWritten } = await fh.write(data, offset, data.length - offset);
              offset += bytesWritten;
            }
            actualSize += data.length;
          }
        } finally {
          await fh.close();
        }

        const metaPath = resolveSafeChild(META_DIR, `${session.fileId}.json`);
        const isVideo = session.mimeType.startsWith('video/');
        const isAudio = session.mimeType.startsWith('audio/');
        const isMp4Family =
          session.mimeType === 'video/mp4' ||
          session.mimeType === 'video/quicktime' ||
          session.mimeType === 'video/x-m4v';

        let fastStartDone = false;
        let hasCover = false;
        let coverChecked = false;

        if (isMp4Family) {
          await ensureMp4FastStart(destFile).catch(() => {});
          fastStartDone = true;
        }

        if (isAudio) {
          const coverPath = resolveSafeChild(FILES_DIR, `${session.fileId}.cover`);
          hasCover = await extractAudioCover(destFile, coverPath).catch(() => false);
          coverChecked = true;
        }

        const meta: FileMeta = {
          fileId: session.fileId,
          ownerId: session.ownerId,
          chatId: session.chatId,
          originalName: session.originalName,
          mimeType: session.mimeType,
          sizeBytes: actualSize,
          accessToken: session.accessToken,
          createdAt: session.createdAt,
          fastStart: fastStartDone,
          compatReady: false,
          hasCover,
          coverChecked,
        };
        await fsp.writeFile(metaPath, JSON.stringify(meta), 'utf-8');
        await fsp.rm(sessionDir, { recursive: true, force: true });

        if (isVideo) {
          // Probe and prepare universal browser-compatible MP4 in background if needed
          void prepareVideoCompatIfNeeded(session.fileId, destFile, metaPath);
        }

        res.json({
          fileId: meta.fileId,
          originalName: meta.originalName,
          mimeType: meta.mimeType,
          sizeBytes: meta.sizeBytes,
          streamUrl: `/api/media/${meta.fileId}?token=${meta.accessToken}`,
        });
      } catch {
        res.status(500).json({ error: 'Error al ensamblar el archivo' });
      }
    }
  );

  const MAX_STREAM_CHUNK = 2 * 1024 * 1024; // 2 MB per 206 window for instant buffering & Cloud Run compatibility
  const fastStartLocks = new Map<string, Promise<void>>();
  const compatLocks = new Map<string, Promise<boolean>>();
  const coverLocks = new Map<string, Promise<boolean>>();

  interface FFProbeResult {
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      disposition?: { attached_pic?: number };
    }>;
    format?: { format_name?: string };
  }

  const probeMedia = async (filePath: string): Promise<FFProbeResult | null> => {
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        ['-v', 'quiet', '-print_format', 'json', '-show_streams', '-show_format', filePath],
        { timeout: 10000, maxBuffer: 2 * 1024 * 1024 }
      );
      return JSON.parse(stdout) as FFProbeResult;
    } catch {
      return null;
    }
  };

  const analyzeVideoCompat = (probe: FFProbeResult | null) => {
    const streams = probe?.streams || [];
    const videoStream = streams.find(
      (s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1
    );
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const vCodec = (videoStream?.codec_name || '').toLowerCase();
    const pixFmt = (videoStream?.pix_fmt || '').toLowerCase();
    const aCodec = (audioStream?.codec_name || '').toLowerCase();
    const fmtName = (probe?.format?.format_name || '').toLowerCase();

    const videoIsH264Safe =
      vCodec === 'h264' && !pixFmt.includes('10') && !pixFmt.includes('12');
    const videoIsWebmSafe = vCodec === 'vp8' || vCodec === 'vp9' || vCodec === 'av1';
    const audioIsMp4Safe = !aCodec || ['aac', 'mp3', 'opus', 'flac'].includes(aCodec);
    const audioIsWebmSafe = !aCodec || ['opus', 'vorbis'].includes(aCodec);

    const isBrowserNative =
      (videoIsH264Safe &&
        audioIsMp4Safe &&
        (fmtName.includes('mp4') || fmtName.includes('mov'))) ||
      (videoIsWebmSafe && audioIsWebmSafe && fmtName.includes('webm'));

    return {
      isBrowserNative,
      canCopyVideo: videoIsH264Safe,
      audioIsMp4Safe,
    };
  };

  const prepareVideoCompatIfNeeded = async (
    fileId: string,
    filePath: string,
    metaPath: string
  ): Promise<boolean> => {
    const existingLock = compatLocks.get(fileId);
    if (existingLock) return existingLock;

    const task = (async () => {
      const compatPath = resolveSafeChild(FILES_DIR, `${fileId}.compat.mp4`);
      const tmpCompatPath = `${compatPath}.${crypto.randomBytes(4).toString('hex')}.tmp.mp4`;
      try {
        const probe = await probeMedia(filePath);
        const { isBrowserNative, canCopyVideo, audioIsMp4Safe } = analyzeVideoCompat(probe);
        if (isBrowserNative) return false;

        const args = [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          filePath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          ...(canCopyVideo
            ? ['-c:v', 'copy']
            : [
                '-vf',
                'scale=trunc(iw/2)*2:trunc(ih/2)*2',
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                '-profile:v',
                'main',
                '-level',
                '4.1',
                '-crf',
                '23',
                '-pix_fmt',
                'yuv420p',
              ]),
          ...(audioIsMp4Safe ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '160k']),
          '-max_muxing_queue_size',
          '1024',
          '-movflags',
          '+faststart',
          tmpCompatPath,
        ];

        await execFileAsync('ffmpeg', args, { timeout: 10 * 60 * 1000 });
        const st = await fsp.stat(tmpCompatPath);
        if (st.size <= 0) {
          await fsp.unlink(tmpCompatPath).catch(() => {});
          return false;
        }
        await fsp.rename(tmpCompatPath, compatPath);
        const metaRaw = await fsp.readFile(metaPath, 'utf-8');
        const meta = JSON.parse(metaRaw) as FileMeta;
        meta.compatReady = true;
        await fsp.writeFile(metaPath, JSON.stringify(meta), 'utf-8');
        return true;
      } catch {
        await fsp.unlink(tmpCompatPath).catch(() => {});
        return false;
      } finally {
        compatLocks.delete(fileId);
      }
    })();

    compatLocks.set(fileId, task);
    return task;
  };

  const detectImageMime = (buf: Buffer): string | null => {
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return 'image/png';
    }
    if (
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }
    return null;
  };

  const extractId3v2CoverBuffer = (buf: Buffer): Buffer | null => {
    const sigIdx = buf.indexOf(Buffer.from('ID3'));
    if (sigIdx === -1 || sigIdx + 10 > buf.length) return null;
    const ver = buf[sigIdx + 3];
    if (ver !== 3 && ver !== 4) return null;
    const tagSize =
      ((buf[sigIdx + 6] & 0x7f) << 21) |
      ((buf[sigIdx + 7] & 0x7f) << 14) |
      ((buf[sigIdx + 8] & 0x7f) << 7) |
      (buf[sigIdx + 9] & 0x7f);
    const tagEnd = Math.min(buf.length, sigIdx + 10 + tagSize);
    let pos = sigIdx + 10;

    while (pos + 10 <= tagEnd) {
      const frameId = buf.toString('ascii', pos, pos + 4);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
      const frameSize =
        ver === 4
          ? ((buf[pos + 4] & 0x7f) << 21) |
            ((buf[pos + 5] & 0x7f) << 14) |
            ((buf[pos + 6] & 0x7f) << 7) |
            (buf[pos + 7] & 0x7f)
          : buf.readUInt32BE(pos + 4);
      if (frameSize <= 0 || pos + 10 + frameSize > tagEnd) break;

      if (frameId === 'APIC') {
        const frameStart = pos + 10;
        const frameEnd = frameStart + frameSize;
        const encoding = buf[frameStart];
        let cursor = frameStart + 1;
        // Skip null-terminated mime string
        const mimeEnd = buf.indexOf(0, cursor);
        if (mimeEnd === -1 || mimeEnd >= frameEnd) break;
        cursor = mimeEnd + 1;
        // Skip picture type byte
        cursor += 1;
        if (cursor >= frameEnd) break;
        // Skip description (UTF-16 uses double-null, ISO-8859-1 / UTF-8 uses single null)
        if (encoding === 1 || encoding === 2) {
          while (cursor + 1 < frameEnd) {
            if (buf[cursor] === 0 && buf[cursor + 1] === 0) {
              cursor += 2;
              break;
            }
            cursor += 2;
          }
        } else {
          const descEnd = buf.indexOf(0, cursor);
          cursor = descEnd === -1 ? frameEnd : descEnd + 1;
        }
        if (cursor < frameEnd) {
          const slice = buf.subarray(cursor, frameEnd);
          if (detectImageMime(slice)) {
            return slice;
          }
        }
      }
      pos += 10 + frameSize;
    }
    return null;
  };

  const extractAudioCover = async (audioPath: string, coverPath: string): Promise<boolean> => {
    const tmpCover = `${coverPath}.${crypto.randomBytes(4).toString('hex')}.jpg`;
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', audioPath, '-map', '0:v:0', '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '2', tmpCover],
        { timeout: 12000 }
      );
      const st = await fsp.stat(tmpCover);
      if (st.size > 0) {
        await fsp.rename(tmpCover, coverPath);
        return true;
      }
    } catch {
      await fsp.unlink(tmpCover).catch(() => {});
    }

    // Fallback: scan head (4 MB) or tail (4 MB) for embedded ID3v2 APIC (e.g. WAV with RIFF id3 chunk)
    try {
      const fd = await fsp.open(audioPath, 'r');
      try {
        const st = await fd.stat();
        const headLen = Math.min(st.size, 4 * 1024 * 1024);
        const headBuf = Buffer.allocUnsafe(headLen);
        await fd.read(headBuf, 0, headLen, 0);
        let img = extractId3v2CoverBuffer(headBuf);
        if (!img && st.size > headLen) {
          const tailLen = Math.min(st.size, 4 * 1024 * 1024);
          const tailBuf = Buffer.allocUnsafe(tailLen);
          await fd.read(tailBuf, 0, tailLen, st.size - tailLen);
          img = extractId3v2CoverBuffer(tailBuf);
        }
        if (img && img.length > 0) {
          await fsp.writeFile(coverPath, img);
          return true;
        }
      } finally {
        await fd.close();
      }
    } catch {
      // No embedded cover art
    }
    return false;
  };

  const copyFileRange = async (
    srcFd: fsp.FileHandle,
    dstFd: fsp.FileHandle,
    start: number,
    end: number
  ) => {
    const chunkBuf = Buffer.allocUnsafe(1024 * 1024);
    let pos = start;
    while (pos < end) {
      const toRead = Math.min(chunkBuf.length, end - pos);
      const { bytesRead } = await srcFd.read(chunkBuf, 0, toRead, pos);
      if (bytesRead <= 0) break;
      let written = 0;
      while (written < bytesRead) {
        const res = await dstFd.write(chunkBuf, written, bytesRead - written);
        written += res.bytesWritten;
      }
      pos += bytesRead;
    }
  };

  const ensureMp4FastStart = async (filePath: string): Promise<boolean> => {
    const fd = await fsp.open(filePath, 'r');
    let fileSize = 0;
    const boxes: Array<{ type: string; offset: number; size: number }> = [];
    let moovBuf: Buffer | null = null;
    let firstMdatOffset = -1;
    let moovBox: { type: string; offset: number; size: number } | null = null;

    try {
      const st = await fd.stat();
      fileSize = st.size;
      if (fileSize < 16) return false;

      const hdr = Buffer.allocUnsafe(16);
      let offset = 0;
      while (offset + 8 <= fileSize) {
        const { bytesRead } = await fd.read(hdr, 0, Math.min(16, fileSize - offset), offset);
        if (bytesRead < 8) break;
        let boxSize = hdr.readUInt32BE(0);
        const type = hdr.toString('ascii', 4, 8);
        let hdrSize = 8;
        if (boxSize === 1) {
          if (bytesRead < 16) break;
          boxSize = Number(hdr.readBigUInt64BE(8));
          hdrSize = 16;
        } else if (boxSize === 0) {
          boxSize = fileSize - offset;
        }
        if (!Number.isFinite(boxSize) || boxSize < hdrSize || offset + boxSize > fileSize) {
          return false;
        }
        boxes.push({ type, offset, size: boxSize });
        if (type === 'mdat' && firstMdatOffset === -1) {
          firstMdatOffset = offset;
        } else if (type === 'moov') {
          if (moovBox) return false; // multiple moov atoms not supported
          moovBox = { type, offset, size: boxSize };
        }
        offset += boxSize;
      }

      if (
        boxes.length === 0 ||
        boxes[0].type !== 'ftyp' ||
        !moovBox ||
        firstMdatOffset === -1 ||
        moovBox.offset < firstMdatOffset ||
        moovBox.size > 64 * 1024 * 1024
      ) {
        return false;
      }

      moovBuf = Buffer.allocUnsafe(moovBox.size);
      let readTotal = 0;
      while (readTotal < moovBox.size) {
        const { bytesRead } = await fd.read(
          moovBuf,
          readTotal,
          moovBox.size - readTotal,
          moovBox.offset + readTotal
        );
        if (bytesRead <= 0) return false;
        readTotal += bytesRead;
      }

      const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'udta', 'mvex']);
      const shift = moovBox.size;
      let overflow = false;

      const patchMoovOffsets = (buf: Buffer, start: number, end: number) => {
        let pos = start;
        while (pos + 8 <= end && !overflow) {
          let sz = buf.readUInt32BE(pos);
          const type = buf.toString('ascii', pos + 4, pos + 8);
          let hLen = 8;
          if (sz === 1) {
            if (pos + 16 > end) break;
            sz = Number(buf.readBigUInt64BE(pos + 8));
            hLen = 16;
          } else if (sz === 0) {
            sz = end - pos;
          }
          if (sz < hLen || pos + sz > end) break;

          if (type === 'stco' && pos + hLen + 8 <= pos + sz) {
            const count = buf.readUInt32BE(pos + hLen + 4);
            const tableStart = pos + hLen + 8;
            if (tableStart + count * 4 <= pos + sz) {
              for (let i = 0; i < count; i++) {
                const entryPos = tableStart + i * 4;
                const oldVal = buf.readUInt32BE(entryPos);
                if (oldVal >= firstMdatOffset) {
                  const nextVal = oldVal + shift;
                  if (nextVal > 0xffffffff) {
                    overflow = true;
                    return;
                  }
                  buf.writeUInt32BE(nextVal, entryPos);
                }
              }
            }
          } else if (type === 'co64' && pos + hLen + 8 <= pos + sz) {
            const count = buf.readUInt32BE(pos + hLen + 4);
            const tableStart = pos + hLen + 8;
            if (tableStart + count * 8 <= pos + sz) {
              for (let i = 0; i < count; i++) {
                const entryPos = tableStart + i * 8;
                const oldVal = buf.readBigUInt64BE(entryPos);
                if (oldVal >= BigInt(firstMdatOffset)) {
                  buf.writeBigUInt64BE(oldVal + BigInt(shift), entryPos);
                }
              }
            }
          } else if (containers.has(type)) {
            patchMoovOffsets(buf, pos + hLen, pos + sz);
          }
          pos += sz;
        }
      };

      patchMoovOffsets(moovBuf, 8, moovBuf.length);
      if (overflow) return false;
    } finally {
      await fd.close();
    }

    if (!moovBuf || !moovBox) return false;

    const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.faststart.tmp`;
    const srcFd = await fsp.open(filePath, 'r');
    const dstFd = await fsp.open(tmpPath, 'w');
    try {
      await copyFileRange(srcFd, dstFd, 0, firstMdatOffset);
      let written = 0;
      while (written < moovBuf.length) {
        const res = await dstFd.write(moovBuf, written, moovBuf.length - written);
        written += res.bytesWritten;
      }
      await copyFileRange(srcFd, dstFd, firstMdatOffset, moovBox.offset);
      await copyFileRange(srcFd, dstFd, moovBox.offset + moovBox.size, fileSize);
    } catch (err) {
      await dstFd.close().catch(() => {});
      await srcFd.close().catch(() => {});
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
    await dstFd.close();
    await srcFd.close();

    const tmpStat = await fsp.stat(tmpPath);
    if (tmpStat.size !== fileSize) {
      await fsp.unlink(tmpPath).catch(() => {});
      return false;
    }
    await fsp.rename(tmpPath, filePath);
    return true;
  };

  const handleMediaRequest = async (req: express.Request, res: express.Response) => {
    try {
      const { fileId } = req.params;
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      if (!SAFE_ID_REGEX.test(fileId) || !token) {
        res.status(403).json({ error: 'Acceso denegado' });
        return;
      }

      const metaPath = resolveSafeChild(META_DIR, `${fileId}.json`);
      const filePath = resolveSafeChild(FILES_DIR, `${fileId}.bin`);
      const metaRaw = await fsp.readFile(metaPath, 'utf-8');
      const meta = JSON.parse(metaRaw) as FileMeta;

      const expectedBuf = Buffer.from(meta.accessToken, 'utf-8');
      const providedBuf = Buffer.from(token, 'utf-8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        res.status(403).json({ error: 'Token inválido' });
        return;
      }

      const isDownload = req.query.download === '1';
      const wantsCompat = req.query.compat === '1' && !isDownload;
      const compatPath = resolveSafeChild(FILES_DIR, `${fileId}.compat.mp4`);
      let serveFilePath = filePath;
      let serveMime =
        !isDownload && meta.mimeType === 'video/x-matroska' ? 'video/webm' : meta.mimeType;

      if (!isDownload && meta.compatReady) {
        try {
          await fsp.access(compatPath);
          serveFilePath = compatPath;
          serveMime = 'video/mp4';
        } catch {
          meta.compatReady = false;
        }
      }

      // Live FFmpeg compatibility fallback when original codec/container isn't natively supported
      if (wantsCompat && serveFilePath === filePath) {
        // Also generate a seekable .compat.mp4 in background for future requests
        void prepareVideoCompatIfNeeded(fileId, filePath, metaPath);

        if (req.method === 'HEAD') {
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.status(200).end();
          return;
        }

        const ff = spawn('ffmpeg', [
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          filePath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0?',
          '-vf',
          'scale=trunc(iw/2)*2:trunc(ih/2)*2',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'zerolatency',
          '-profile:v',
          'main',
          '-level',
          '4.1',
          '-pix_fmt',
          'yuv420p',
          '-g',
          '48',
          '-keyint_min',
          '48',
          '-c:a',
          'aac',
          '-ac',
          '2',
          '-ar',
          '48000',
          '-b:a',
          '128k',
          '-max_muxing_queue_size',
          '1024',
          '-f',
          'mp4',
          '-movflags',
          'frag_keyframe+empty_moov+default_base_moof',
          'pipe:1',
        ]);

        let started = false;
        let stderrLog = '';
        ff.stderr.on('data', (d: Buffer) => {
          if (stderrLog.length < 2000) stderrLog += d.toString('utf8');
        });

        res.on('close', () => {
          if (!res.writableEnded) {
            ff.kill('SIGKILL');
          }
        });

        ff.on('error', () => {
          if (!res.headersSent) res.status(500).json({ error: 'No se pudo transcodificar el video' });
          else res.end();
        });

        ff.stdout.on('data', (chunk: Buffer) => {
          if (!started) {
            started = true;
            res.status(200);
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader(
              'Content-Disposition',
              `inline; filename*=UTF-8''${encodeURIComponent(meta.originalName)}`
            );
            res.flushHeaders();
          }
          if (!res.write(chunk)) {
            ff.stdout.pause();
            res.once('drain', () => ff.stdout.resume());
          }
        });

        ff.stdout.on('end', () => {
          if (!started && !res.headersSent) {
            if (stderrLog) console.error('FFmpeg compat error:', stderrLog);
            res.status(500).json({ error: 'Formato de video no procesable' });
          } else if (!res.writableEnded) {
            res.end();
          }
        });
        return;
      }

      const isMp4Family =
        serveMime === 'video/mp4' ||
        serveMime === 'video/quicktime' ||
        serveMime === 'video/x-m4v';

      if (serveFilePath === filePath && isMp4Family && !meta.fastStart) {
        let pending = fastStartLocks.get(fileId);
        if (!pending) {
          pending = (async () => {
            try {
              await ensureMp4FastStart(filePath);
              meta.fastStart = true;
              await fsp.writeFile(metaPath, JSON.stringify(meta), 'utf-8');
            } catch {
              // Keep original file if faststart cannot be applied
            } finally {
              fastStartLocks.delete(fileId);
            }
          })();
          fastStartLocks.set(fileId, pending);
        }
        await pending;
      }

      const stat = await fsp.stat(serveFilePath);
      const fileSize = stat.size;

      res.setHeader('Content-Type', serveMime);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=31536000');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `${isDownload ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(meta.originalName)}`
      );

      if (req.method === 'HEAD') {
        res.status(200);
        res.setHeader('Content-Length', String(fileSize));
        res.end();
        return;
      }

      const range = req.headers.range;
      if (range) {
        const match = range.match(/bytes=(\d*)-(\d*)/);
        if (!match) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        let start = 0;
        let end = fileSize - 1;
        if (!match[1] && match[2]) {
          // Suffix-byte-range: bytes=-N
          const suffix = Number(match[2]);
          start = Math.max(0, fileSize - suffix);
        } else {
          start = match[1] ? Number(match[1]) : 0;
          const requestedEnd = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
          end = isDownload
            ? requestedEnd
            : Math.min(requestedEnd, start + MAX_STREAM_CHUNK - 1, fileSize - 1);
        }

        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }

        const chunkLength = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(chunkLength));
        res.flushHeaders();

        const stream = fs.createReadStream(serveFilePath, {
          start,
          end,
          highWaterMark: 256 * 1024,
        });
        res.on('close', () => {
          if (!res.writableEnded) {
            stream.destroy();
          }
        });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.end();
        });
        stream.pipe(res);
      } else {
        res.status(200);
        if (fileSize <= 20 * 1024 * 1024) {
          res.setHeader('Content-Length', String(fileSize));
        }
        res.flushHeaders();
        const stream = fs.createReadStream(serveFilePath, { highWaterMark: 256 * 1024 });
        res.on('close', () => {
          if (!res.writableEnded) {
            stream.destroy();
          }
        });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.end();
        });
        stream.pipe(res);
      }
    } catch {
      res.status(404).json({ error: 'Archivo no encontrado' });
    }
  };

  const handleCoverRequest = async (req: express.Request, res: express.Response) => {
    try {
      const { fileId } = req.params;
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      if (!SAFE_ID_REGEX.test(fileId) || !token) {
        res.status(403).end();
        return;
      }

      const metaPath = resolveSafeChild(META_DIR, `${fileId}.json`);
      const filePath = resolveSafeChild(FILES_DIR, `${fileId}.bin`);
      const coverPath = resolveSafeChild(FILES_DIR, `${fileId}.cover`);
      const metaRaw = await fsp.readFile(metaPath, 'utf-8');
      const meta = JSON.parse(metaRaw) as FileMeta;

      const expectedBuf = Buffer.from(meta.accessToken, 'utf-8');
      const providedBuf = Buffer.from(token, 'utf-8');
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        res.status(403).end();
        return;
      }

      if (!meta.coverChecked) {
        let pending = coverLocks.get(fileId);
        if (!pending) {
          pending = (async () => {
            try {
              const found = await extractAudioCover(filePath, coverPath);
              meta.coverChecked = true;
              meta.hasCover = found;
              await fsp.writeFile(metaPath, JSON.stringify(meta), 'utf-8');
              return found;
            } catch {
              return false;
            } finally {
              coverLocks.delete(fileId);
            }
          })();
          coverLocks.set(fileId, pending);
        }
        await pending;
      }

      if (!meta.hasCover) {
        res.status(204).end();
        return;
      }

      const coverData = await fsp.readFile(coverPath);
      const imgMime = detectImageMime(coverData) || 'image/jpeg';
      res.setHeader('Content-Type', imgMime);
      res.setHeader('Content-Length', String(coverData.length));
      res.setHeader('Cache-Control', 'private, max-age=31536000');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.status(200).send(coverData);
    } catch {
      res.status(204).end();
    }
  };

  // HTTP 206 Partial Content Media Streaming & Download + Embedded Audio Cover Art
  app.head('/api/media/:fileId/cover', handleCoverRequest);
  app.get('/api/media/:fileId/cover', handleCoverRequest);
  app.head('/api/media/:fileId', handleMediaRequest);
  app.get('/api/media/:fileId', handleMediaRequest);

  // --- Vite Dev / Production Static Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Telecatan server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Telecatan server:', err);
  process.exit(1);
});

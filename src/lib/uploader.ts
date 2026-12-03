import { auth } from './firebase';

export interface UploadedFileResult {
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  streamUrl: string;
}

export async function uploadFileInChunks(
  file: File,
  chatId: string,
  onProgress: (uploadedBytes: number, totalBytes: number, pct: number, stage: 'uploading' | 'assembling') => void
): Promise<UploadedFileResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para subir archivos.');
  }

  const token = await user.getIdToken();
  const initResp = await fetch('/api/upload/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      chatId,
    }),
  });

  if (!initResp.ok) {
    const err = await initResp.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Error al iniciar la subida');
  }

  const { uploadId, chunkSize } = (await initResp.json()) as {
    uploadId: string;
    fileId: string;
    chunkSize: number;
  };

  const totalSize = Math.max(file.size, 1);
  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
  let uploadedBeforeChunk = 0;

  for (let index = 0; index < totalChunks; index++) {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const blob = file.slice(start, end);
    const currentToken = await user.getIdToken();

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `/api/upload/${encodeURIComponent(uploadId)}/chunk?index=${index}`);
      xhr.setRequestHeader('Authorization', `Bearer ${currentToken}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const loadedTotal = uploadedBeforeChunk + ev.loaded;
          const pct = Math.min(99, Math.round((loadedTotal / totalSize) * 100));
          onProgress(loadedTotal, file.size, pct, 'uploading');
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Error subiendo fragmento ${index + 1}`));
        }
      };
      xhr.onerror = () => reject(new Error('Error de red durante la subida'));
      xhr.send(blob);
    });

    uploadedBeforeChunk += blob.size;
    onProgress(
      uploadedBeforeChunk,
      file.size,
      Math.min(99, Math.round((uploadedBeforeChunk / totalSize) * 100)),
      'uploading'
    );
  }

  onProgress(file.size, file.size, 99, 'assembling');
  const finalToken = await user.getIdToken();
  const completeResp = await fetch(`/api/upload/${encodeURIComponent(uploadId)}/complete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${finalToken}`,
    },
    body: JSON.stringify({ totalChunks }),
  });

  if (!completeResp.ok) {
    const err = await completeResp.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Error al ensamblar el archivo');
  }

  onProgress(file.size, file.size, 100, 'assembling');
  return (await completeResp.json()) as UploadedFileResult;
}

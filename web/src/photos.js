// Fotos de progresso. Ficam só neste aparelho (IndexedDB): não são enviadas ao servidor nem entram no backup.
import { idbKv } from './data/idb-kv.js';

const kv = idbKv();
const INDEX = (user) => `fotos:${user}:indice`;
const KEY = (user, id) => `fotos:${user}:f:${id}`;
let user = 'local';
export const setPhotoUser = (id) => { user = id || 'local'; };

/** Reduz a imagem para caber em 1280 px no lado maior e devolve um JPEG (data URL). */
export async function shrink(file, max = 1280) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export async function listPhotos() {
  const [index] = await kv.getMany([INDEX(user)]);
  return [...(index ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}
export async function getPhoto(id) { return (await kv.getMany([KEY(user, id)]))[0] ?? null; }
/** `pose`: 'front' | 'side' | 'back' (ou nada, nas fotos antigas). */
export async function addPhoto(file, date, pose = null) {
  const data = await shrink(file);
  const id = Date.now();
  const index = [...(await listPhotos()), { id, date, ...(pose ? { pose } : {}) }];
  await kv.setMany([[KEY(user, id), data], [INDEX(user), index]]);
  return id;
}
export async function removePhoto(id) {
  const index = (await listPhotos()).filter((p) => p.id !== id);
  await kv.setMany([[KEY(user, id), null], [INDEX(user), index]]);
}

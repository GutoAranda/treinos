// Leitura do arquivo de exportação do Apple Saúde (export.zip ou export.xml) direto no navegador,
// em fluxo: o arquivo pode ter centenas de MB e nunca é carregado inteiro na memória nem enviado a lugar algum.
import { activityAggregator, nightsFromSegments, parseAppleSleep } from './logic.js';

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
const u64 = (v, o) => Number(v.getBigUint64(o, true));
const view = async (blob) => new DataView(await blob.arrayBuffer());

/** Localiza o XML principal dentro do zip e devolve um fluxo com o conteúdo descompactado. */
async function xmlStreamFromZip(file) {
  const tailSize = Math.min(file.size, 70000);
  const tail = await view(file.slice(file.size - tailSize));
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Arquivo zip inválido.');
  let count = u16(tail, eocd + 10);
  let cdSize = u32(tail, eocd + 12);
  let cdOffset = u32(tail, eocd + 16);
  // Zip64 (arquivos muito grandes): os valores reais ficam em outro registro.
  if (eocd >= 20 && u32(tail, eocd - 20) === 0x07064b50) {
    const z = await view(file.slice(u64(tail, eocd - 12), u64(tail, eocd - 12) + 56));
    if (u32(z, 0) === 0x06064b50) { count = u64(z, 32); cdSize = u64(z, 40); cdOffset = u64(z, 48); }
  }
  const cd = await view(file.slice(cdOffset, cdOffset + cdSize));
  const names = new TextDecoder();
  let best = null;
  for (let o = 0, n = 0; n < count && o + 46 <= cd.byteLength && u32(cd, o) === 0x02014b50; n++) {
    const nameLen = u16(cd, o + 28), extraLen = u16(cd, o + 30), commentLen = u16(cd, o + 32);
    const name = names.decode(new Uint8Array(cd.buffer, cd.byteOffset + o + 46, nameLen));
    const entry = { name, method: u16(cd, o + 10), size: u32(cd, o + 20), full: u32(cd, o + 24), offset: u32(cd, o + 42) };
    for (let e = o + 46 + nameLen; e + 4 <= o + 46 + nameLen + extraLen;) {
      const id = u16(cd, e), len = u16(cd, e + 2);
      if (id === 1) { // campo zip64: só traz os valores que estouraram 32 bits, nesta ordem
        let p = e + 4;
        if (entry.full === 0xffffffff) { entry.full = u64(cd, p); p += 8; }
        if (entry.size === 0xffffffff) { entry.size = u64(cd, p); p += 8; }
        if (entry.offset === 0xffffffff) entry.offset = u64(cd, p);
      }
      e += 4 + len;
    }
    // O arquivo principal é o maior .xml que não é o resumo clínico (CDA).
    if (/\.xml$/i.test(name) && !/cda/i.test(name) && (!best || entry.full > best.full)) best = entry;
    o += 46 + nameLen + extraLen + commentLen;
  }
  if (!best) throw new Error('Não encontrei o arquivo de dados dentro do zip. Use o "exportar.zip" gerado pelo app Saúde.');
  const local = await view(file.slice(best.offset, best.offset + 30));
  if (u32(local, 0) !== 0x04034b50) throw new Error('Arquivo zip inválido.');
  const start = best.offset + 30 + u16(local, 26) + u16(local, 28);
  const data = file.slice(start, start + best.size).stream();
  if (best.method === 0) return data;
  if (best.method !== 8) throw new Error('Formato de compactação não suportado.');
  return data.pipeThrough(new DecompressionStream('deflate-raw'));
}

/**
 * Lê um export do Apple Saúde: noites de sono, passos, frequência cardíaca e peso.
 * @param since só considera registros a partir desta data (AAAA-MM-DD), para não trazer anos de histórico.
 */
export async function readAppleHealth(file, { since = '', onProgress = () => {} } = {}) {
  const stream = /\.zip$/i.test(file.name) ? await xmlStreamFromZip(file) : file.stream();
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  const segments = [];
  const activity = activityAggregator();
  let carry = '';
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.length;
    const text = carry + value;
    // Só processa até o fim da última marcação completa; o resto fica para o próximo pedaço.
    const cut = text.lastIndexOf('>') + 1;
    carry = text.slice(cut);
    const chunk = text.slice(0, cut);
    if (chunk.includes('SleepAnalysis')) segments.push(...parseAppleSleep(chunk));
    if (/StepCount|HeartRate|BodyMass/.test(chunk)) activity.add(chunk);
    onProgress(read);
  }
  const from = since ? new Date(`${since}T00:00:00`) : null;
  return { nights: nightsFromSegments(from ? segments.filter((x) => x.end >= from) : segments), ...activity.result(since) };
}

/** Só as noites de sono (mantido para quem já usava). */
export const readAppleSleep = async (file, opts) => (await readAppleHealth(file, opts)).nights;

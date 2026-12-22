// Armazenamento chave-valor no IndexedDB do navegador (sem limite prático de tamanho, ao contrário do localStorage).
import { memoryKv } from './local-db.js';

const DB = 'treinos';
const STORE = 'kv';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function idbKv() {
  if (typeof indexedDB === 'undefined') return memoryKv();
  let dbp = null;
  const tx = async (mode, work) => {
    dbp ??= open();
    const db = await dbp;
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const out = work(t.objectStore(STORE));
      t.oncomplete = () => resolve(out.map ? out.map((r) => r.result) : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  };
  return {
    getMany: (keys) => tx('readonly', (s) => keys.map((k) => s.get(k))),
    // Todas as chaves em uma única transação: tabela e fila de envio nunca ficam fora de sincronia.
    setMany: (entries) => tx('readwrite', (s) => { entries.forEach(([k, v]) => s.put(v, k)); return {}; }),
    /**
     * Lê `keys`, entrega os valores a `fn` e grava as entradas que ela devolver (nulo = nada), tudo na MESMA transação:
     * outra aba que queira gravar espera a vez dela, e nenhuma apaga o que a outra acabou de guardar. `fn` é síncrona.
     */
    update: async (keys, fn) => {
      dbp ??= open();
      const db = await dbp;
      return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, 'readwrite'), s = t.objectStore(STORE), reads = keys.map((k) => s.get(k));
        let failed = null;
        const work = () => { try { (fn(reads.map((r) => r.result)) ?? []).forEach(([k, v]) => s.put(v, k)); } catch (err) { failed = err; t.abort(); } };
        if (reads.length) reads.at(-1).onsuccess = work; else work();
        t.oncomplete = () => resolve();
        t.onerror = () => reject(failed ?? t.error);
        t.onabort = () => reject(failed ?? t.error);
      });
    },
    /** Só os nomes das chaves (os valores não são lidos). */
    keys: async () => (await tx('readonly', (s) => [s.getAllKeys()]))[0] ?? [],
    removePrefix: (prefix) => tx('readwrite', (s) => { s.delete(IDBKeyRange.bound(prefix, `${prefix}￿`)); return {}; }),
  };
}

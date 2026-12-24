/* db.js — IndexedDB helper (Schema v2: sessions / slides / audioChunks)
 * Plain script attaching `globalThis.SlidesDB` so it works in both the
 * service worker (importScripts) and extension pages (<script src>). */

(() => {
  'use strict';

  const DB_NAME = 'umr-session';
  const DB_VERSION = 2;

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        // v1 -> v2: v1 'slides' store has no sessionId; recreate (pre-release, no data).
        if (db.objectStoreNames.contains('slides')) {
          db.deleteObjectStore('slides');
        }
        if (!db.objectStoreNames.contains('sessions')) {
          db.createObjectStore('sessions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('slides')) {
          const s = db.createObjectStore('slides', { keyPath: 'id', autoIncrement: true });
          s.createIndex('by-session', 'sessionId', { unique: false });
        }
        if (!db.objectStoreNames.contains('audioChunks')) {
          const c = db.createObjectStore('audioChunks', { keyPath: 'id', autoIncrement: true });
          c.createIndex('by-session', 'sessionId', { unique: false });
        }
        console.log(`[db] upgraded v${e.oldVersion} -> v${DB_VERSION}`);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function req(r) {
    return new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  /** Run `fn(stores)` inside one IDB transaction, resolving with its return value. */
  async function withTx(storeNames, mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(storeNames, mode);
      const stores = {};
      for (const n of storeNames) stores[n] = t.objectStore(n);
      let value;
      let settled = false;
      Promise.resolve(fn(stores, t)).then(
        (v) => { value = v; }, // runs in a microtask before the tx 'complete' task
        (err) => {
          try { t.abort(); } catch (_) {}
          settled = true;
          reject(err);
        }
      );
      t.oncomplete = () => { if (!settled) { settled = true; resolve(value); } };
      t.onerror = () => { if (!settled) { settled = true; reject(t.error); } };
      t.onabort = () => { if (!settled) { settled = true; reject(t.error || new Error('tx aborted')); } };
    });
  }

  function deleteByIndex(index, key) {
    return new Promise((resolve, reject) => {
      const curReq = index.openCursor(IDBKeyRange.only(key));
      curReq.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) { cursor.delete(); cursor.continue(); }
        else resolve();
      };
      curReq.onerror = () => reject(curReq.error);
    });
  }

  globalThis.SlidesDB = {
    async createSession(meta) {
      const now = Date.now();
      const session = {
        id: meta.id,
        title: meta.title || meta.id,
        createdAt: meta.createdAt || now,
        updatedAt: meta.updatedAt || now,
        status: meta.status || 'active',
        mimeType: meta.mimeType || '',
        slideCount: 0,
        audioChunkCount: 0,
      };
      return withTx(['sessions'], 'readwrite', (stores) =>
        req(stores.sessions.put(session)).then(() => session.id));
    },

    async updateSession(id, patch) {
      return withTx(['sessions'], 'readwrite', async (stores) => {
        const s = await req(stores.sessions.get(id));
        if (s) {
          Object.assign(s, patch);
          s.updatedAt = Date.now();
          await req(stores.sessions.put(s));
        }
        return s;
      });
    },

    async getSessions() {
      return withTx(['sessions'], 'readonly', async (stores) => {
        const all = await req(stores.sessions.getAll());
        return all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      });
    },

    async getSession(id) {
      return withTx(['sessions'], 'readonly', (stores) => req(stores.sessions.get(id)));
    },

    /** Cascade-delete a session plus its slides and audioChunks. */
    async deleteSession(id) {
      return withTx(['sessions', 'slides', 'audioChunks'], 'readwrite', async (stores) => {
        await deleteByIndex(stores.slides.index('by-session'), id);
        await deleteByIndex(stores.audioChunks.index('by-session'), id);
        await req(stores.sessions.delete(id));
      });
    },

    async addSlide(sessionId, dataUrl, width, height, timestamp) {
      return withTx(['slides'], 'readwrite', (stores) =>
        req(stores.slides.add({ sessionId, dataUrl, width, height, timestamp })));
    },

    async getSlides(sessionId) {
      return withTx(['slides'], 'readonly', (stores) =>
        req(stores.slides.index('by-session').getAll(IDBKeyRange.only(sessionId))));
    },

    async countSlides(sessionId) {
      return withTx(['slides'], 'readonly', (stores) =>
        req(stores.slides.index('by-session').count(IDBKeyRange.only(sessionId))));
    },

    async deleteSlide(id) {
      return withTx(['slides'], 'readwrite', (stores) => req(stores.slides.delete(id)));
    },

    async addAudioChunk(sessionId, seq, blob, timestamp) {
      return withTx(['audioChunks'], 'readwrite', (stores) =>
        req(stores.audioChunks.add({ sessionId, seq, blob, timestamp })));
    },

    async getAudioChunks(sessionId) {
      return withTx(['audioChunks'], 'readonly', async (stores) => {
        const all = await req(stores.audioChunks.index('by-session').getAll(IDBKeyRange.only(sessionId)));
        return all.sort((a, b) => a.seq - b.seq);
      });
    },

    /** File-name-safe timestamp: '2026-12-24_14-30' (for downloads). */
    tsFile(ms) {
      const d = new Date(ms);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
    },

    /** Readable session title: '2026-12-24 14:30'. */
    tsTitle(ms) {
      const d = new Date(ms);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    },

    /** Flag leftover 'active' sessions (crashed before a clean stop) as 'crashed'. */
    async markDanglingSessionsAsCrashed() {
      return withTx(['sessions'], 'readwrite', async (stores) => {
        const all = await req(stores.sessions.getAll());
        let n = 0;
        for (const s of all) {
          if (s.status === 'active') {
            s.status = 'crashed';
            s.updatedAt = Date.now();
            await req(stores.sessions.put(s));
            n++;
          }
        }
        return n;
      });
    },
  };
})();
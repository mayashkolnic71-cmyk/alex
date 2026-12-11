/* ==========================================================================
   IndexedDB + LocalStorage Persistence Engine
   Supports large user-uploaded images & videos (Blobs) plus JSON site state.
   ========================================================================== */

(function () {
  const DB_NAME = "BalanceHarmonyIntegrativeDB";
  const DB_VERSION = 1;
  const STATE_KEY = "site_state_v1";
  const FALLBACK_LS_KEY = "balance_harmony_state_v1";

  let dbPromise = null;
  const activeObjectUrls = new Map();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains("kv")) {
            db.createObjectStore("kv");
          }
          if (!db.objectStoreNames.contains("blobs")) {
            db.createObjectStore("blobs");
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function idbGet(storeName, key) {
    return openDB().then((db) => {
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, "readonly");
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    });
  }

  function idbSet(storeName, key, val) {
    return openDB().then((db) => {
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, "readwrite");
          tx.objectStore(storeName).put(val, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    });
  }

  function idbDelete(storeName, key) {
    return openDB().then((db) => {
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, "readwrite");
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    });
  }

  function idbClearAll() {
    return openDB().then((db) => {
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(["kv", "blobs"], "readwrite");
          tx.objectStore("kv").clear();
          tx.objectStore("blobs").clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    });
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  async function dataUrlToBlob(dataUrl) {
    const res = await fetch(dataUrl);
    return res.blob();
  }

  const SiteStorage = {
    async loadState() {
      const defaults = deepClone(window.DEFAULT_SITE_DATA);
      let saved = await idbGet("kv", STATE_KEY);
      if (!saved) {
        try {
          const raw = localStorage.getItem(FALLBACK_LS_KEY);
          if (raw) saved = JSON.parse(raw);
        } catch (e) {
          saved = null;
        }
      }
      if (!saved) {
        return defaults;
      }
      return {
        ...defaults,
        ...saved,
        location: { ...defaults.location, ...(saved.location || {}) },
        textOverrides: { ...(saved.textOverrides || {}) },
        mediaItems: Array.isArray(saved.mediaItems) ? saved.mediaItems : defaults.mediaItems,
        reviews: Array.isArray(saved.reviews) ? saved.reviews : defaults.reviews
      };
    },

    async saveState(state) {
      await idbSet("kv", STATE_KEY, state);
      try {
        localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(state));
      } catch (e) {
        // Ignore localStorage quota overflow; IndexedDB holds full state.
      }
    },

    async saveFileBlob(file) {
      const blobId = "blob_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      const ok = await idbSet("blobs", blobId, file);
      if (ok) {
        const objUrl = URL.createObjectURL(file);
        activeObjectUrls.set(blobId, objUrl);
        return { ref: "idb://" + blobId, url: objUrl };
      }
      // Fallback to DataURL if IndexedDB is blocked
      const dataUrl = await blobToDataUrl(file);
      return { ref: dataUrl, url: dataUrl };
    },

    async resolveMediaUrl(ref) {
      if (!ref || typeof ref !== "string") return "";
      if (!ref.startsWith("idb://")) return ref;
      const blobId = ref.slice("idb://".length);
      if (activeObjectUrls.has(blobId)) {
        return activeObjectUrls.get(blobId);
      }
      const blob = await idbGet("blobs", blobId);
      if (!blob) return "";
      const objUrl = URL.createObjectURL(blob);
      activeObjectUrls.set(blobId, objUrl);
      return objUrl;
    },

    async deleteBlobIfStored(ref) {
      if (!ref || typeof ref !== "string" || !ref.startsWith("idb://")) return;
      const blobId = ref.slice("idb://".length);
      if (activeObjectUrls.has(blobId)) {
        URL.revokeObjectURL(activeObjectUrls.get(blobId));
        activeObjectUrls.delete(blobId);
      }
      await idbDelete("blobs", blobId);
    },

    async exportBackup(state) {
      const copy = deepClone(state);
      const inlineRef = async (ref) => {
        if (!ref || !ref.startsWith("idb://")) return ref;
        const blob = await idbGet("blobs", ref.slice("idb://".length));
        if (!blob) return "";
        // Avoid crashing JSON export on gigantic >30MB videos
        if (blob.size > 30 * 1024 * 1024) return ref;
        return blobToDataUrl(blob);
      };

      copy.heroImage = await inlineRef(copy.heroImage);
      copy.aboutImage = await inlineRef(copy.aboutImage);
      for (const item of copy.mediaItems) {
        item.src = await inlineRef(item.src);
      }
      return copy;
    },

    async importBackup(jsonObj) {
      if (!jsonObj || typeof jsonObj !== "object" || !Array.isArray(jsonObj.mediaItems)) {
        throw new Error("Invalid backup format");
      }
      const persistDataUrl = async (ref) => {
        if (typeof ref === "string" && ref.startsWith("data:")) {
          const blob = await dataUrlToBlob(ref);
          const stored = await this.saveFileBlob(blob);
          return stored.ref;
        }
        return ref;
      };

      const clean = deepClone(jsonObj);
      clean.heroImage = await persistDataUrl(clean.heroImage);
      clean.aboutImage = await persistDataUrl(clean.aboutImage);
      for (const item of clean.mediaItems) {
        item.src = await persistDataUrl(item.src);
      }
      await this.saveState(clean);
      return clean;
    },

    async resetAll() {
      for (const url of activeObjectUrls.values()) {
        URL.revokeObjectURL(url);
      }
      activeObjectUrls.clear();
      await idbClearAll();
      try {
        localStorage.removeItem(FALLBACK_LS_KEY);
      } catch (e) {}
      return deepClone(window.DEFAULT_SITE_DATA);
    }
  };

  window.SiteStorage = SiteStorage;
})();

const DB_NAME = 'wealthmap_local_policy_handles';
const STORE_NAME = 'handles';
const DB_VERSION = 1;
const CACHE_PREFIX = 'wealthmap_local_policy_paths_';

export const LOCAL_POLICY_TAB_LABELS = {
  health: 'Health Insurance',
  car: 'Car Insurance',
  bike: 'Two-wheeler Insurance',
};

export function getLocalHandleKey(clientId, tabKey) {
  return `${clientId || 'draft'}_${tabKey}`;
}

export function getLocalPolicyPathCache(clientId) {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(`${CACHE_PREFIX}${clientId || 'draft'}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalPolicyPathCache(clientId, tabKey, path) {
  try {
    if (typeof localStorage === 'undefined' || !tabKey) return;
    const current = getLocalPolicyPathCache(clientId);
    if (path) {
      current[tabKey] = path;
    } else {
      delete current[tabKey];
    }
    localStorage.setItem(`${CACHE_PREFIX}${clientId || 'draft'}`, JSON.stringify(current));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Persist a FileSystemFileHandle in IndexedDB for reopening a local policy file. */
export async function savePolicyFileHandle(key, handle) {
  if (!key || !handle) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Retrieve a previously saved FileSystemFileHandle from IndexedDB. */
export async function getPolicyFileHandle(key) {
  if (!key) return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

/** Remove a saved FileSystemFileHandle from IndexedDB. */
export async function deletePolicyFileHandle(key) {
  if (!key) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Open a saved local policy file using its IndexedDB handle, or copy the path as fallback. */
export async function openLocalPolicyFile(clientId, tabKey, savedPath = '') {
  try {
    const handle = await getPolicyFileHandle(getLocalHandleKey(clientId, tabKey));
    if (handle) {
      let perm = await handle.queryPermission?.({ mode: 'read' });
      if (perm !== 'granted' && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: 'read' });
      }
      if (perm === 'granted') {
        const file = await handle.getFile();
        const blobUrl = URL.createObjectURL(file);
        window.open(blobUrl, '_blank', 'noopener,noreferrer');
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return { opened: true, copied: false };
      }
    }
  } catch {
    // Fall through to clipboard fallback
  }

  let copied = false;
  if (savedPath && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(savedPath);
      copied = true;
    } catch {
      copied = false;
    }
  }
  return { opened: false, copied };
}

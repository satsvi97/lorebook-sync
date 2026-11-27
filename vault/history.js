/**
 * Local snapshot history backed by IndexedDB. Keeps vault archives and their
 * manifests so the diff between any two dates needs no network at all.
 */

const DB_NAME = 'lorebook-sync-vault';
const DB_VERSION = 1;
const STORE = 'snapshots';

function openDb() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE)) {
                const store = db.createObjectStore(STORE, { keyPath: 'id' });
                store.createIndex('createdAt', 'createdAt');
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function withStore(mode, fn) {
    const db = await openDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const store = tx.objectStore(STORE);
            let result;
            try {
                result = fn(store);
            } catch (err) {
                reject(err);
                return;
            }
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

function requestToPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

export async function listSnapshots() {
    const db = await openDb();
    try {
        const tx = db.transaction(STORE, 'readonly');
        const index = tx.objectStore(STORE).index('createdAt');
        const all = await requestToPromise(index.getAll());
        return all.map(record => ({
            id: record.id,
            createdAt: record.createdAt,
            size: record.size,
            manifest: record.manifest,
        })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    } finally {
        db.close();
    }
}

export async function saveSnapshot(record) {
    const db = await openDb();
    try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(record);
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
        return record.id;
    } finally {
        db.close();
    }
}

export async function loadSnapshot(id) {
    const db = await openDb();
    try {
        const tx = db.transaction(STORE, 'readonly');
        return await requestToPromise(tx.objectStore(STORE).get(id));
    } finally {
        db.close();
    }
}

export async function deleteSnapshot(id) {
    const db = await openDb();
    try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
    } finally {
        db.close();
    }
}

/**
 * Keeps the newest `keep` snapshots, deletes the rest.
 */
export async function pruneSnapshots(keep = 20) {
    const snapshots = await listSnapshots();
    const extra = snapshots.slice(keep);
    for (const snapshot of extra) {
        await deleteSnapshot(snapshot.id);
    }
    return extra.length;
}

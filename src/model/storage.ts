import type { Block, Snapshot } from './snapshot';

const DATABASE_NAME = 'workveil';
const DATABASE_VERSION = 2;
const SNAPSHOTS_STORE = 'snapshots';
const COLLECTIONS_STORE = 'collections';

export type SnapshotSummary = Pick<Snapshot, 'id' | 'title' | 'url' | 'capturedAt' | 'kind'> & {
  blocks: Pick<Block, 'id' | 'kind' | 'text' | 'level'>[];
};

let databasePromise: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;

  let opening: Promise<IDBDatabase>;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SNAPSHOTS_STORE)) {
        database.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(COLLECTIONS_STORE)) {
        database.createObjectStore(COLLECTIONS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        if (databasePromise === opening) databasePromise = undefined;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error('无法打开本地资料库。'));
  }).catch((error: unknown) => {
    if (databasePromise === opening) databasePromise = undefined;
    throw error;
  });

  databasePromise = opening;
  return opening;
}

export function openWorkveilDatabase(): Promise<IDBDatabase> {
  return openDatabase();
}

export function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('资料库事务已中止。'));
    transaction.onerror = () => reject(transaction.error ?? new Error('资料库事务失败。'));
  });
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('资料库请求失败。'));
  });
}

export async function saveSnapshot(snapshot: Snapshot): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(SNAPSHOTS_STORE, 'readwrite');
  const completed = transactionComplete(transaction);
  transaction.objectStore(SNAPSHOTS_STORE).put(snapshot);
  await completed;
}

export async function listSnapshots(): Promise<Snapshot[]> {
  const database = await openDatabase();
  const transaction = database.transaction(SNAPSHOTS_STORE, 'readonly');
  const completed = transactionComplete(transaction);
  const request = requestResult(transaction.objectStore(SNAPSHOTS_STORE).getAll());
  const [snapshots] = await Promise.all([request, completed]) as [Snapshot[], void];
  return snapshots.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
}

export async function listSnapshotSummaries(): Promise<SnapshotSummary[]> {
  const database = await openDatabase();
  const transaction = database.transaction(SNAPSHOTS_STORE, 'readonly');
  const completed = transactionComplete(transaction);
  const summaries: SnapshotSummary[] = [];
  const request = transaction.objectStore(SNAPSHOTS_STORE).openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const snapshot = cursor.value as Snapshot;
    summaries.push({
      id: snapshot.id,
      title: snapshot.title,
      url: snapshot.url,
      capturedAt: snapshot.capturedAt,
      kind: snapshot.kind,
      blocks: snapshot.blocks.map(({ id, kind, text, level }) => ({ id, kind, text: text.slice(0, 240), level })),
    });
    cursor.continue();
  };
  await completed;
  return summaries.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
}

export async function getSnapshot(id: string): Promise<Snapshot | undefined> {
  const database = await openDatabase();
  const transaction = database.transaction(SNAPSHOTS_STORE, 'readonly');
  const completed = transactionComplete(transaction);
  const request = requestResult(transaction.objectStore(SNAPSHOTS_STORE).get(id));
  const [snapshot] = await Promise.all([request, completed]) as [Snapshot | undefined, void];
  return snapshot;
}

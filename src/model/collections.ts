import type { Collection } from './collection';
import { openWorkveilDatabase, requestResult, transactionComplete } from './storage';

const STORE = 'collections';

export async function listCollections(): Promise<Collection[]> {
  const database = await openWorkveilDatabase();
  const transaction = database.transaction(STORE, 'readonly');
  const completed = transactionComplete(transaction);
  const request = requestResult(transaction.objectStore(STORE).getAll()) as Promise<Collection[]>;
  const [collections] = await Promise.all([request, completed]) as [Collection[], void];
  return collections.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export async function createCollection(title: string): Promise<Collection> {
  const collection: Collection = {
    id: crypto.randomUUID(),
    title: title.trim() || '未命名资料集',
    view: 'document',
    layout: 'chapters',
    entries: [],
    updatedAt: new Date().toISOString(),
  };
  const database = await openWorkveilDatabase();
  const transaction = database.transaction(STORE, 'readwrite');
  const completed = transactionComplete(transaction);
  const request = requestResult(transaction.objectStore(STORE).add(collection));
  await Promise.all([request, completed]);
  return collection;
}

export async function getCollection(id: string): Promise<Collection | undefined> {
  const database = await openWorkveilDatabase();
  const transaction = database.transaction(STORE, 'readonly');
  const completed = transactionComplete(transaction);
  const request = requestResult(transaction.objectStore(STORE).get(id)) as Promise<Collection | undefined>;
  const [collection] = await Promise.all([request, completed]) as [Collection | undefined, void];
  return collection;
}

export async function changeCollection(
  id: string,
  mutate: (draft: Collection) => void,
): Promise<Collection> {
  const database = await openWorkveilDatabase();
  const transaction = database.transaction(STORE, 'readwrite');
  const completed = transactionComplete(transaction);
  let updated: Collection | undefined;
  let failure: unknown;
  const store = transaction.objectStore(STORE);
  const lookup = store.get(id);

  lookup.onsuccess = () => {
    const current = lookup.result as Collection | undefined;
    if (!current) {
      failure = new Error('找不到这份资料集。');
      transaction.abort();
      return;
    }
    try {
      const draft: Collection = {
        ...current,
        entries: current.entries.map((entry) => ({ ...entry })),
      };
      mutate(draft);
      draft.id = id;
      draft.updatedAt = new Date().toISOString();
      updated = draft;
      store.put(draft);
    } catch (error) {
      failure = error;
      transaction.abort();
    }
  };

  try {
    await completed;
  } catch (error) {
    throw failure ?? error;
  }
  if (!updated) throw failure ?? new Error('更新资料集失败。');
  return updated;
}

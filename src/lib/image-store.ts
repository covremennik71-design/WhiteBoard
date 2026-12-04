const DATABASE_NAME = "whiteboardmbc-canvas-assets";
const DATABASE_VERSION = 1;
const STORE_NAME = "images";
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Хранилище изображений недоступно в этом окружении."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => { database.close(); databasePromise = null; };
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error("Не удалось открыть хранилище изображений."));
    request.onblocked = () => reject(new Error("Хранилище изображений занято другой вкладкой."));
  }).catch(error => { databasePromise = null; throw error; });
  return databasePromise!;
}

function newAssetId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? ("image-" + Date.now() + "-" + Math.random().toString(16).slice(2));
}

export async function saveImageAsset(blob: Blob): Promise<string> {
  if (!(blob instanceof Blob) || !blob.type.startsWith("image/")) throw new TypeError("Можно сохранить только файл изображения.");
  const id = newAssetId();
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(blob, id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Не удалось сохранить изображение."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Сохранение изображения отменено."));
  });
  return id;
}

export async function loadImageAsset(id: string): Promise<Blob | null> {
  if (!id || id.length > 128) return null;
  const database = await openDatabase();
  return new Promise<Blob | null>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(id);
    let result: Blob | null = null;
    request.onsuccess = () => { result = request.result instanceof Blob ? request.result : null; };
    request.onerror = () => reject(request.error ?? new Error("Не удалось прочитать изображение."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error ?? new Error("Ошибка чтения изображения."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Чтение изображения отменено."));
  });
}

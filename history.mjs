const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('comic-history', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('comics', { keyPath: 'id', autoIncrement: true });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction(mode, operation) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('comics', mode);
    const request = operation(tx.objectStore('comics'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export function addComic(comic) {
  return transaction('readwrite', (store) => store.add(comic));
}

export async function listComics() {
  return (await transaction('readonly', (store) => store.getAll())).reverse();
}

export function deleteComic(id) {
  return transaction('readwrite', (store) => store.delete(id));
}

export function storeImages(id, images) {
  return transaction('readwrite', (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result) return;
      const current = request.result;
      const merged = current.images.map((image, index) =>
        image instanceof Blob ? image : images[index]);
      store.put({ ...current, images: merged });
    };
    return request;
  });
}

export async function cacheImages(images) {
  return Promise.all(images.map(async (image) => {
    if (typeof image !== 'string' || !image.startsWith('https://')) return image;
    try {
      const origin = new URL(image).origin + '/*';
      if (!(await chrome.permissions.contains({ origins: [origin] }))) return image;
      const response = await fetch(image, {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) return image;
      const blob = await response.blob();
      return /^image\/(png|jpeg|webp|gif|avif)$/i.test(blob.type) ? blob : image;
    } catch {
      return image;
    }
  }));
}

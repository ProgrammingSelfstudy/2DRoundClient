// One account per browser profile. IndexedDB can persist a non-exportable Web Crypto key.
type Entry = { account: string; key: CryptoKey; iv: Uint8Array; cipher: ArrayBuffer };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("2dround.login", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("credentials");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function record<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("credentials", mode);
      const request = operation(tx.objectStore("credentials"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function canRememberPassword(): boolean {
  return typeof indexedDB !== "undefined" && !!globalThis.crypto?.subtle;
}

export async function readPassword(account: string): Promise<string> {
  if (!canRememberPassword()) return "";
  try {
    const entry: Entry | undefined = await record("readonly", store => store.get("last"));
    if (entry?.account !== account) return "";
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: entry.iv }, entry.key, entry.cipher);
    return new TextDecoder().decode(plain);
  } catch { return ""; }
}

export async function rememberPassword(account: string, password: string): Promise<boolean> {
  if (!canRememberPassword()) return false;
  try {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(password));
    await record("readwrite", store => store.put({ account, key, iv, cipher }, "last"));
    return true;
  } catch { return false; }
}

export async function forgetPassword(): Promise<boolean> {
  if (typeof indexedDB === "undefined") return true;
  try {
    await record("readwrite", store => store.delete("last"));
    return true;
  } catch { return false; }
}

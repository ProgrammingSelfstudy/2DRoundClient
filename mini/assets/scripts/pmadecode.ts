interface Pixels { width: number; height: number; data: Uint8Array }

// Serialized into the Blob worker as well as called on the page. Keep this synchronous function
// closed over nothing: async transforms and imported helpers live outside the worker's realm.
function readPixels(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, bitmap: CanvasImageSource, width: number, height: number): Pixels {
  ctx.drawImage(bitmap, 0, 0);
  const px = ctx.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    data[i] = (px[i] * a + 127) / 255;
    data[i + 1] = (px[i + 1] * a + 127) / 255;
    data[i + 2] = (px[i + 2] * a + 127) / 255;
    data[i + 3] = a;
  }
  return { width, height, data };
}

export function pmaWorkerSource(): string {
  return `const read = ${readPixels.toString()};
self.onmessageerror = () => self.postMessage({unavailable: true});
self.onmessage = async ({data: {id, blob}}) => {
  let bitmap;
  try {
    if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") {
      self.postMessage({id, unavailable: true});
      return;
    }
    bitmap = await createImageBitmap(blob, {premultiplyAlpha: "none"});
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    if (!ctx) {
      self.postMessage({id, unavailable: true});
      return;
    }
    const pixels = read(ctx, bitmap, bitmap.width, bitmap.height);
    self.postMessage({id, pixels}, [pixels.data.buffer]);
  } catch {
    self.postMessage({id}); // The page can try its decoder on the same Blob.
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
  }
};`;
}

function browserWorker(): Worker | null {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
  const url = URL.createObjectURL(new Blob([pmaWorkerSource()], { type: "text/javascript" }));
  try { return new Worker(url); }
  finally { URL.revokeObjectURL(url); }
}

async function decodeOnPage(blob: Blob): Promise<Pixels> {
  const canvas = document.createElement("canvas");
  const draw = (image: CanvasImageSource, width: number, height: number) => {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    return readPixels(ctx, image, width, height);
  };
  if (typeof createImageBitmap === "function") {
    // Some page decoders expose the API but reject the format or the options.
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none" }); }
    catch { /* Try HTMLImageElement with the same bytes. */ }
    if (bitmap) {
      try { return draw(bitmap, bitmap.width, bitmap.height); }
      finally { bitmap.close?.(); }
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Image decode failed"));
      img.src = url;
    });
    return draw(img, img.naturalWidth, img.naturalHeight);
  } finally { URL.revokeObjectURL(url); }
}

// A null result hands a job back to the caller with its original Blob. Network and page
// decode errors propagate to the owning texture cache, which evicts the rejected promise.
export function createPmaLoader(makeWorker = browserWorker, pageDecode = decodeOnPage) {
  let worker: Worker | null | undefined;
  let nextId = 0;
  const pending = new Map<number, (pixels: Pixels | null) => void>();

  function retire(w: Worker, unavailable: boolean) {
    if (worker !== w) return;
    worker = unavailable ? null : undefined;
    w.terminate();
    pending.forEach(finish => finish(null));
    pending.clear();
  }

  function getWorker() {
    if (worker !== undefined) return worker;
    try { worker = makeWorker(); }
    catch { return null; } // CSP, permissions, or a worker that could not start
    const w = worker;
    if (w) {
      w.onmessage = ({ data }: MessageEvent<{ id: number; pixels?: Pixels; unavailable?: boolean }>) => {
        if (worker !== w) return;
        if (data.unavailable) { retire(w, true); return; }
        const finish = pending.get(data.id);
        pending.delete(data.id);
        finish?.(data.pixels ?? null);
      };
      w.onerror = w.onmessageerror = () => retire(w, false);
    }
    return w;
  }

  return async (url: string): Promise<Pixels> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const w = getWorker();
    if (w) {
      const pixels = await new Promise<Pixels | null>(resolve => {
        const id = nextId++;
        // A killed worker can disappear without an error event. The download is already complete.
        const watchdog = setTimeout(() => retire(w, false), 30_000);
        pending.set(id, result => { clearTimeout(watchdog); resolve(result); });
        try { w.postMessage({ id, blob }); }
        catch { retire(w, false); }
      });
      if (pixels) return pixels;
    }
    return pageDecode(blob);
  };
}

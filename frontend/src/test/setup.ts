import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll } from "vitest";

import { server } from "./server";

// Mock Service Worker intercepts every API call made during tests.
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
  window.localStorage.clear();
});
afterAll(() => server.close());

// jsdom lacks a few browser APIs that Radix UI components touch.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.setPointerCapture = () => {};
}

// jsdom's Blob/File lack the byte-reading methods Node's fetch/MSW need to serialise multipart
// bodies (uploads would hang in `request.formData()`), so they are polyfilled through FileReader.
function readBlob<T>(blob: Blob, method: "readAsArrayBuffer" | "readAsText"): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as T);
    reader.onerror = () => reject(reader.error);
    reader[method](blob);
  });
}
const defineBlobMethod = (name: string, value: unknown) => {
  if (typeof (Blob.prototype as unknown as Record<string, unknown>)[name] !== "function") {
    Object.defineProperty(Blob.prototype, name, { value, configurable: true, writable: true });
  }
};
defineBlobMethod("arrayBuffer", function (this: Blob) {
  return readBlob<ArrayBuffer>(this, "readAsArrayBuffer");
});
defineBlobMethod("text", function (this: Blob) {
  return readBlob<string>(this, "readAsText");
});
defineBlobMethod("stream", function (this: Blob) {
  const bytes = readBlob<ArrayBuffer>(this, "readAsArrayBuffer");
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(new Uint8Array(await bytes));
      controller.close();
    },
  });
});

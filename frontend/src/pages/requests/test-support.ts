/**
 * Test double for `XMLHttpRequest` backed by `fetch`, so MSW (which does not complete jsdom's
 * XHR in this environment) can serve multipart uploads made through `uploadForm`.
 */
type ProgressHandler = (event: { lengthComputable: boolean; loaded: number; total: number }) => void;

export class FetchBackedXHR {
  upload: { onprogress: ProgressHandler | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 0;
  responseText = "";
  withCredentials = false;
  private method = "GET";
  private url = "";
  private headers: Record<string, string> = {};

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  abort(): void {
    this.onabort?.();
  }

  send(body: FormData | null): void {
    fetch(this.url, { method: this.method, headers: this.headers, body })
      .then(async (response) => {
        this.status = response.status;
        this.responseText = await response.text();
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 });
        this.onload?.();
      })
      .catch(() => this.onerror?.());
  }
}

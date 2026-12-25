export interface HttpAdapter {
  get(url: string, options: RequestOptions): Promise<HttpResponse>;
  post(url: string, body: unknown, options: RequestOptions): Promise<HttpResponse>;
}

export interface RequestOptions {
  headers: Record<string, string>;
  /** As in `fetch`: skips every cache on the way. */
  cache?: "no-store";
  /** Aborts the request when it takes longer than the `timeout` of the form. */
  signal?: AbortSignal;
}

export interface HttpResponse {
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

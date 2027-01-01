import { ApiError } from '../common/errors.js';

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

export interface ObjectStorage {
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer>;
}

// shortcut: unsigned path-style PUT, valid only for the unauthenticated local SeaweedFS in
// docker-compose. Switch to a SigV4 client (AWS SDK) before any real S3 endpoint is used.
export class HttpObjectStorage implements ObjectStorage {
  constructor(
    private readonly endpoint = process.env.S3_ENDPOINT ??
      'http://localhost:8333',
    private readonly bucket = process.env.S3_BUCKET ?? 'source-documents',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async put(
    key: string,
    data: Buffer,
    contentType = 'application/octet-stream',
  ): Promise<void> {
    const res = await this.fetchFn(`${this.endpoint}/${this.bucket}/${key}`, {
      method: 'PUT',
      headers: { 'content-type': contentType },
      body: new Uint8Array(data),
    });
    if (!res.ok)
      throw new Error(`Object storage PUT failed: HTTP ${res.status}`);
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.fetchFn(`${this.endpoint}/${this.bucket}/${key}`);
    if (res.status === 404)
      throw new ApiError(404, 'NOT_FOUND', 'Object not found');
    if (!res.ok)
      throw new Error(`Object storage GET failed: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

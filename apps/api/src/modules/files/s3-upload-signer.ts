import { createHash, createHmac } from 'node:crypto';
import type { UploadSigner } from '../partners/application.repository.js';

type S3UploadConfig = Readonly<{
  endpoint: string;
  accessKey: string;
  secretKey: string;
  region: string;
  bucket: string;
  internalEndpoint?: string;
}>;
const hmac = (key: Buffer | string, value: string): Buffer =>
  createHmac('sha256', key).update(value).digest();
const encode = (value: string): string =>
  encodeURIComponent(value).replace(
    /[!'()*]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Short-lived S3 Signature V4 PUT signer for private MinIO/S3 buckets. */
export class S3UploadSigner implements UploadSigner {
  constructor(private readonly config: S3UploadConfig) {}

  async signPut(
    key: string,
    contentType: string,
    _size: number,
    writeOnce = false,
  ): Promise<string> {
    return this.sign(
      'PUT',
      key,
      600,
      writeOnce
        ? 'content-length;content-type;host;if-none-match'
        : 'content-length;content-type;host',
      `content-length:${_size}\ncontent-type:${contentType.trim()}\nhost`,
      this.config.endpoint,
      writeOnce,
    );
  }

  async signGet(key: string): Promise<string> {
    return this.sign('GET', key, 120, 'host', 'host');
  }

  async objectExists(key: string): Promise<boolean> {
    const url = await this.sign(
      'HEAD',
      key,
      60,
      'host',
      'host',
      this.config.internalEndpoint ?? this.config.endpoint,
    );
    const response = await fetch(url, { method: 'HEAD' });
    if (response.status === 404) return false;
    if (!response.ok) throw new Error('Object storage availability check failed');
    return true;
  }

  private sign(
    method: 'GET' | 'PUT' | 'HEAD',
    key: string,
    expires: number,
    signedHeaders: string,
    headers: string,
    endpointValue = this.config.endpoint,
    writeOnce = false,
  ): string {
    const endpoint = new URL(endpointValue);
    const date = new Date();
    const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/gu, '');
    const shortDate = amzDate.slice(0, 8);
    const credentialScope = `${shortDate}/${this.config.region}/s3/aws4_request`;
    const objectPath = `${endpoint.pathname.replace(/\/$/u, '')}/${encode(this.config.bucket)}/${key.split('/').map(encode).join('/')}`;
    const params: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.config.accessKey}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(expires),
      'X-Amz-SignedHeaders': signedHeaders,
    };
    const canonicalQuery = Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => `${encode(name)}=${encode(value)}`)
      .join('&');
    const canonicalHeaders = `${headers}:${endpoint.host}\n${writeOnce ? 'if-none-match:*\n' : ''}`;
    const canonicalRequest = [
      method,
      objectPath,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      hmacSha256(canonicalRequest),
    ].join('\n');
    const dateKey = hmac(`AWS4${this.config.secretKey}`, shortDate);
    const regionKey = hmac(dateKey, this.config.region);
    const serviceKey = hmac(regionKey, 's3');
    const signingKey = hmac(serviceKey, 'aws4_request');
    params['X-Amz-Signature'] = hmac(signingKey, stringToSign).toString('hex');
    return `${endpoint.origin}${objectPath}?${Object.entries(params)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => `${encode(name)}=${encode(value)}`)
      .join('&')}`;
  }
}

function hmacSha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

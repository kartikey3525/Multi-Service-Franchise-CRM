import { describe, expect, it } from 'vitest';
import { S3UploadSigner } from './s3-upload-signer.js';

describe('S3UploadSigner', () => {
  it('signs one private object key with content type, length, and a short expiry', async () => {
    const signer = new S3UploadSigner({
      endpoint: 'http://localhost:9000',
      accessKey: 'local-key',
      secretKey: 'local-only-secret',
      region: 'us-east-1',
      bucket: 'kyc',
    });
    const value = new URL(
      await signer.signPut('applications/app-123/file-456', 'application/pdf', 1024),
    );
    expect(value.pathname).toBe('/kyc/applications/app-123/file-456');
    expect(value.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(value.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(value.searchParams.get('X-Amz-Credential')).toContain('/s3/aws4_request');
    expect(value.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/u);
    const view = new URL(await signer.signGet('applications/app-123/file-456'));
    expect(view.searchParams.get('X-Amz-Expires')).toBe('120');
    expect(view.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
  });
});

/** S3-compatible storage (MinIO in dev, any provider in production). */
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Config } from '../config.ts';

export type Bucket = 'public' | 'private';

export class Storage {
  readonly client: S3Client;
  readonly #buckets: Record<Bucket, string>;
  readonly #publicBase: string;

  constructor(config: Config) {
    this.client = new S3Client({
      region: config.S3_REGION,
      ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      },
    });
    this.#buckets = { public: config.S3_BUCKET_PUBLIC, private: config.S3_BUCKET_PRIVATE };
    this.#publicBase = config.PUBLIC_ASSET_BASE_URL.replace(/\/+$/, '');
  }

  bucketName(b: Bucket) {
    return this.#buckets[b];
  }

  /** Private files never get a public URL; they go through signed URLs (tender-responses). */
  publicUrl(key: string) {
    return `${this.#publicBase}/${key}`;
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.#buckets[bucket],
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: bucket === 'public' ? 'public, max-age=31536000, immutable' : 'private, no-store',
      }),
    );
  }

  async delete(bucket: Bucket, key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.#buckets[bucket], Key: key }));
  }

  async ping() {
    await this.client.send(new HeadBucketCommand({ Bucket: this.#buckets.public }));
  }

  /** Dev/test convenience: create both buckets and make the public one anonymously readable. */
  async ensureBuckets() {
    for (const b of ['public', 'private'] as const) {
      const name = this.#buckets[b];
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: name }));
      } catch {
        await this.client.send(new CreateBucketCommand({ Bucket: name }));
      }
    }
    await this.client.send(
      new PutBucketPolicyCommand({
        Bucket: this.#buckets.public,
        Policy: JSON.stringify({
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: { AWS: ['*'] },
              Action: ['s3:GetObject'],
              Resource: [`arn:aws:s3:::${this.#buckets.public}/*`],
            },
          ],
        }),
      }),
    );
  }
}

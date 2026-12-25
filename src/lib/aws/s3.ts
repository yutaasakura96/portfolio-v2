import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3Client = new S3Client({
  region: process.env.S3_REGION,
  credentials: {
    accessKeyId: process.env.APP_AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.APP_AWS_SECRET_ACCESS_KEY!,
  },
});

const BUCKET = process.env.S3_BUCKET_NAME!;
const CLOUDFRONT_URL = process.env.NEXT_PUBLIC_CLOUDFRONT_URL!;

/**
 * Localhost uses the same bucket as the live site, and its database is a copy with
 * the same record ids. Only the live site may therefore delete files.
 */
function mayDeleteAssets(): boolean {
  return process.env.NEXT_PUBLIC_APP_URL === "https://asakurayuta.dev";
}

/**
 * Upload a buffer to S3 and return the CloudFront URL.
 */
export async function uploadToS3(
  buffer: Buffer,
  key: string,
  contentType: string
): Promise<string> {
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );

  return `${CLOUDFRONT_URL}/${key}`;
}

/**
 * Delete a single object from S3. Does nothing outside the live site.
 */
export async function deleteFromS3(key: string): Promise<void> {
  if (!mayDeleteAssets()) {
    console.warn(`Kept ${key}: files are only deleted by the live site`);
    return;
  }
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: BUCKET,
      Key: key,
    })
  );
}

/**
 * Delete all objects under a given prefix (e.g., "projects/abc123/").
 * Note: ListObjectsV2 returns at most 1000 objects per call — sufficient for a portfolio CMS.
 */
export async function deleteS3Folder(prefix: string): Promise<number> {
  const listResult = await s3Client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET,
      Prefix: prefix,
    })
  );

  if (!listResult.Contents || listResult.Contents.length === 0) {
    return 0;
  }

  await Promise.all(listResult.Contents.map((obj) => deleteFromS3(obj.Key!)));

  return listResult.Contents.length;
}

/**
 * Delete all size variants of an image given one of its keys.
 * e.g., given "projects/abc/thumb_xyz.webp", also deletes med_, lg_, orig_ variants.
 */
export async function deleteImageVariants(key: string): Promise<void> {
  const lastSlash = key.lastIndexOf("/");
  const folder = key.substring(0, lastSlash + 1);
  const filename = key.substring(lastSlash + 1);

  // These two put the marker in the middle: doc_orig_<id>, cert_orig_<id>.
  const original = filename.match(/^(doc|cert)_(?!orig_)(.+)$/);
  if (original) {
    await Promise.all([
      deleteFromS3(key),
      deleteFromS3(`${folder}${original[1]}_orig_${original[2]}`),
    ]);
    return;
  }

  const match = filename.match(
    /^(?:thumb_|med_|lg_|orig_|featured_|headshot_|company_|badge_)(.+)$/
  );
  if (!match) {
    await deleteFromS3(key);
    return;
  }

  const baseId = match[1];
  const prefixes = [
    "thumb_",
    "med_",
    "lg_",
    "orig_",
    "featured_",
    "headshot_",
    "company_",
    "badge_",
  ];

  await Promise.all(
    prefixes.map((prefix) =>
      deleteFromS3(`${folder}${prefix}${baseId}`).catch(() => {
        // Silently ignore missing variants
      })
    )
  );
}

/** The bucket key of a file on this site's asset host, or null for any other address. */
function assetKey(url: string): string | null {
  if (!CLOUDFRONT_URL || !url.startsWith(`${CLOUDFRONT_URL}/`) || !URL.canParse(url)) return null;
  return decodeURIComponent(new URL(url).pathname.slice(1)) || null;
}

/**
 * Delete the file behind a record after that record stopped using it. Call it after
 * the database write. A failure is logged only: the record change already happened.
 */
export async function deleteUnusedAsset(
  before: string | null | undefined,
  after: string | null | undefined,
  isStillUsed: (url: string) => Promise<boolean>
): Promise<void> {
  if (!before || before === after) return;
  try {
    const key = assetKey(before);
    if (key && !(await isStillUsed(before))) await deleteImageVariants(key);
  } catch (error) {
    console.error(`Could not delete the unused file ${before}:`, error);
  }
}

export async function getPresignedUploadUrl(key: string, contentType: string) {
  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  });

  return getSignedUrl(s3Client, command, { expiresIn: 3600 });
}

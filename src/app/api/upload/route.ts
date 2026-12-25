import { requireAuth } from "@/app/api/auth";
import { deleteImageVariants, uploadToS3 } from "@/lib/aws/s3";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import {
  processCertificateImage,
  processEducationDocumentImage,
  processFeaturedImage,
  processImage,
  processLogoImage,
  processProfileImage,
} from "@/lib/image-processor";
import { getClientIp, rateLimit } from "@/lib/rate-limit";
import { nanoid } from "nanoid";
import { NextRequest } from "next/server";
import { z } from "zod";

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ALLOWED_PDF_MIME = "application/pdf";
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_FOLDERS = [
  "projects",
  "blog",
  "profile",
  "logos",
  "certifications",
  "resume",
  "education",
] as const;

type AllowedFolder = (typeof ALLOWED_FOLDERS)[number];

/** A record id, or "new" before the first save. It becomes part of the storage key. */
const entityIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const deleteUploadSchema = z.object({
  key: z.string().min(1).max(500),
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Rate limit: 20 requests per minute per IP
  const ip = getClientIp(req);
  const rateLimitResult = await rateLimit(`upload:${ip}`, 20, 60 * 1000);
  if (!rateLimitResult.success) {
    throw new ApiError(
      "Rate limit exceeded. Try again later.",
      429,
      ErrorCodes.RATE_LIMIT_EXCEEDED
    );
  }

  await requireAuth();

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const folder = formData.get("folder") as string | null;
  const entityId = formData.get("entityId") as string | null;

  if (!file) {
    throw new ApiError("File is required", 400, "MISSING_FILE");
  }
  if (!folder || !ALLOWED_FOLDERS.includes(folder as AllowedFolder)) {
    throw new ApiError(
      `Invalid folder. Must be one of: ${ALLOWED_FOLDERS.join(", ")}`,
      400,
      "INVALID_FOLDER"
    );
  }

  if (entityId && !entityIdSchema.safeParse(entityId).success) {
    throw new ApiError("Invalid entityId", 400, "INVALID_ENTITY_ID");
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new ApiError("File size exceeds 10MB limit", 400, "FILE_TOO_LARGE");
  }

  // Handle resume (PDF) upload separately
  if (folder === "resume") {
    if (file.type !== ALLOWED_PDF_MIME) {
      throw new ApiError("Resume must be a PDF file", 400, "INVALID_FILE_TYPE");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    // A new key each time: files are cached for a year, so a reused address would
    // keep showing the old resume.
    const key = `resume/resume_${nanoid(12)}.pdf`;
    const url = await uploadToS3(buffer, key, "application/pdf");

    return Response.json({
      data: {
        urls: { original: url },
        key,
      },
    });
  }

  // Handle education documents (PDFs and images)
  if (folder === "education") {
    const allowedEducationTypes = [...ALLOWED_MIME_TYPES, ALLOWED_PDF_MIME];
    if (!allowedEducationTypes.includes(file.type)) {
      throw new ApiError(
        "Invalid file type. Allowed: PDF, JPEG, PNG, WebP, GIF",
        400,
        "INVALID_FILE_TYPE"
      );
    }
    if (!entityId) {
      throw new ApiError("entityId is required for education uploads", 400, "MISSING_ENTITY_ID");
    }

    const fileId = nanoid(12);
    const rawBuffer = Buffer.from(await file.arrayBuffer());

    let url: string;
    let key: string;

    if (file.type === ALLOWED_PDF_MIME) {
      key = `education/${entityId}/doc_${fileId}.pdf`;
      url = await uploadToS3(rawBuffer, key, "application/pdf");

      return Response.json({
        data: {
          urls: { original: url },
          key,
        },
      });
    } else {
      const result = await processEducationDocumentImage(rawBuffer, entityId, fileId);
      const [displayUrl, origUrl] = await Promise.all([
        uploadToS3(result.display.buffer, result.display.key, result.display.contentType),
        uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
      ]);

      return Response.json({
        data: {
          urls: { display: displayUrl, original: origUrl },
          key: result.display.key,
        },
      });
    }
  }

  // Validate image MIME type
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new ApiError(
      `Invalid file type. Allowed: ${ALLOWED_MIME_TYPES.join(", ")}`,
      400,
      "INVALID_FILE_TYPE"
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const fileId = nanoid(12);

  let urls: Record<string, string>;
  let primaryKey: string;

  switch (folder as AllowedFolder) {
    case "profile": {
      const result = await processProfileImage(buffer, fileId);
      const [displayUrl, origUrl] = await Promise.all([
        uploadToS3(result.display.buffer, result.display.key, result.display.contentType),
        uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
      ]);
      urls = { display: displayUrl, original: origUrl };
      primaryKey = result.display.key;
      break;
    }

    case "logos": {
      if (!entityId) {
        throw new ApiError("entityId is required for logo uploads", 400, "MISSING_ENTITY_ID");
      }
      const result = await processLogoImage(buffer, folder, entityId, fileId);
      const [displayUrl, origUrl] = await Promise.all([
        uploadToS3(result.display.buffer, result.display.key, result.display.contentType),
        uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
      ]);
      urls = { display: displayUrl, original: origUrl };
      primaryKey = result.display.key;
      break;
    }

    case "certifications": {
      if (!entityId) {
        throw new ApiError(
          "entityId is required for certification uploads",
          400,
          "MISSING_ENTITY_ID"
        );
      }
      const variant = formData.get("variant") as string | null;
      if (variant === "certificate") {
        const result = await processCertificateImage(buffer, entityId, fileId);
        const [displayUrl, origUrl] = await Promise.all([
          uploadToS3(result.display.buffer, result.display.key, result.display.contentType),
          uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
        ]);
        urls = { display: displayUrl, original: origUrl };
        primaryKey = result.display.key;
      } else {
        const result = await processLogoImage(buffer, "certifications", entityId, fileId);
        const [displayUrl, origUrl] = await Promise.all([
          uploadToS3(result.display.buffer, result.display.key, result.display.contentType),
          uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
        ]);
        urls = { display: displayUrl, original: origUrl };
        primaryKey = result.display.key;
      }
      break;
    }

    case "blog": {
      if (!entityId) {
        throw new ApiError(
          "entityId (post ID) is required for blog uploads",
          400,
          "MISSING_ENTITY_ID"
        );
      }
      const result = await processFeaturedImage(buffer, entityId, fileId);
      const [featuredUrl, origUrl] = await Promise.all([
        uploadToS3(result.featured.buffer, result.featured.key, result.featured.contentType),
        uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
      ]);
      urls = { featured: featuredUrl, original: origUrl };
      primaryKey = result.featured.key;
      break;
    }

    case "projects":
    default: {
      const result = await processImage(buffer, {
        folder,
        entityId: entityId || undefined,
        fileId,
      });
      const [thumbUrl, medUrl, lgUrl, origUrl] = await Promise.all([
        uploadToS3(result.thumbnail.buffer, result.thumbnail.key, result.thumbnail.contentType),
        uploadToS3(result.medium.buffer, result.medium.key, result.medium.contentType),
        uploadToS3(result.large.buffer, result.large.key, result.large.contentType),
        uploadToS3(result.original.buffer, result.original.key, result.original.contentType),
      ]);
      urls = {
        thumbnail: thumbUrl,
        medium: medUrl,
        large: lgUrl,
        original: origUrl,
      };
      primaryKey = result.original.key;
      break;
    }
  }

  return Response.json({
    data: { urls, key: primaryKey },
  });
});

export const DELETE = withErrorHandler(async (req: NextRequest) => {
  await requireAuth();

  const body = await req.json();
  const parsed = deleteUploadSchema.safeParse(body);

  if (!parsed.success) {
    throw new ApiError("Invalid request body", 400, ErrorCodes.VALIDATION_ERROR);
  }

  const { key } = parsed.data;

  const validPrefixes = [
    "projects/",
    "blog/",
    "profile/",
    "logos/",
    "certifications/",
    "resume/",
    "education/",
  ];
  if (!validPrefixes.some((prefix) => key.startsWith(prefix)) || key.split("/").includes("..")) {
    throw new ApiError("Invalid key prefix", 400, "INVALID_KEY");
  }

  await deleteImageVariants(key);

  return new Response(null, { status: 204 });
});

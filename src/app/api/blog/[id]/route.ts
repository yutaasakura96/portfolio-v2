import { requireAuthOrApiKey } from "@/app/api/auth";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { deleteS3Folder, deleteUnusedAsset } from "@/lib/aws/s3";
import { prisma } from "@/lib/prisma-client";
import { calculateReadingTime } from "@/lib/reading-time";
import { revalidateDetailPages } from "@/lib/revalidate";
import { clearStaleTranslations } from "@/lib/stale-translations";
import { blogPostUpdateSchema } from "@/lib/validations/blog";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

// GET /api/blog/[id] — get single post (includes content)
export const GET = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;

    const post = await prisma.blogPost.findUnique({ where: { id } });

    if (!post) {
      throw new ApiError("Post not found", 404, ErrorCodes.NOT_FOUND);
    }

    // Draft posts require auth
    if (post.status === "DRAFT") {
      await requireAuthOrApiKey(request);
    }

    return Response.json({ data: post });
  }
);

// PUT /api/blog/[id] — update post
export const PUT = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    await requireAuthOrApiKey(request);

    const existing = await prisma.blogPost.findUnique({ where: { id } });
    if (!existing) {
      throw new ApiError("Post not found", 404, ErrorCodes.NOT_FOUND);
    }

    const body = await request.json();
    const parsed = blogPostUpdateSchema.safeParse(body);

    if (!parsed.success) {
      throw new ApiError(
        "Validation failed",
        400,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.flatten()
      );
    }

    const data = Object.fromEntries(
      Object.entries(parsed.data).filter(([, v]) => v !== undefined)
    ) as typeof parsed.data;

    // Check slug uniqueness if changed
    if (data.slug && data.slug !== existing.slug) {
      const slugTaken = await prisma.blogPost.findUnique({
        where: { slug: data.slug },
      });
      if (slugTaken) {
        throw new ApiError("A post with this slug already exists", 409, ErrorCodes.CONFLICT);
      }
    }

    // Recalculate read time if content changed
    let readTime = existing.readTime;
    if (data.content) {
      readTime = calculateReadingTime(data.content);
    }

    // Handle publish: set publishedAt on first publish; preserve on unpublish
    let publishedAt = existing.publishedAt;
    if (data.status === "PUBLISHED" && !existing.publishedAt) {
      publishedAt = new Date();
    }

    const post = await prisma.blogPost.update({
      where: { id },
      data: {
        ...data,
        readTime,
        publishedAt,
        ...clearStaleTranslations("blogPost", existing, data),
      },
    });

    revalidatePath("/blog");
    revalidateDetailPages("/blog", [existing.slug, data.slug ?? existing.slug]);
    revalidatePath("/");

    return Response.json({ data: post });
  }
);

// DELETE /api/blog/[id] — delete post
export const DELETE = withErrorHandler(
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    await requireAuthOrApiKey(request);

    const post = await prisma.blogPost.findUnique({ where: { id } });
    if (!post) {
      throw new ApiError("Post not found", 404, ErrorCodes.NOT_FOUND);
    }

    await prisma.blogPost.delete({ where: { id } });

    revalidatePath("/blog");
    revalidateDetailPages("/blog", [post.slug]);
    revalidatePath("/");

    // After the row is gone, so a failed delete never leaves a post without images.
    await deleteS3Folder(`blog/${id}/`).catch((error) => {
      console.error(`Could not delete the images of post ${id}:`, error);
    });
    // A cover uploaded before the first save is stored under "new", not this id.
    await deleteUnusedAsset(
      post.featuredImage,
      null,
      async (url) => (await prisma.blogPost.count({ where: { featuredImage: url } })) > 0
    );

    return new Response(null, { status: 204 });
  }
);

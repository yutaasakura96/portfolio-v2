// @vitest-environment node
//
// Editing content must not leave removed text in the Japanese copy or on cached
// pages. Prisma is mocked narrowly because the logic under test is the update data.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { model, revalidatePathMock, deleteObjectsMock, deleteUnusedAssetMock } = vi.hoisted(() => ({
  model: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
  },
  revalidatePathMock: vi.fn(),
  deleteObjectsMock: vi.fn(),
  deleteUnusedAssetMock: vi.fn(),
}));

vi.mock("@/app/api/auth", () => ({ requireAuthOrApiKey: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/aws/s3", () => ({
  deleteImageVariants: deleteObjectsMock,
  deleteS3Folder: deleteObjectsMock,
  deleteUnusedAsset: deleteUnusedAssetMock,
}));
vi.mock("@/lib/prisma-client", () => ({
  Prisma: { JsonNull: "JsonNull" },
  prisma: {
    experience: model,
    education: model,
    skill: model,
    skillCategory: model,
    project: model,
    blogPost: model,
    hero: model,
    aboutPage: model,
    siteSettings: model,
  },
}));

import { PUT as putAbout } from "./about/route";
import { DELETE as deletePost, PUT as putPost } from "./blog/[id]/route";
import { DELETE as deleteEducation, PUT as putEducation } from "./education/[id]/route";
import { PUT as putExperience } from "./experience/[id]/route";
import { PUT as putHero } from "./hero/route";
import { DELETE as deleteProject, PUT as putProject } from "./projects/[id]/route";
import { PUT as putSettings } from "./settings/route";
import { DELETE as deleteSkill } from "./skills/[id]/route";

const context = { params: Promise.resolve({ id: "1" }) };

function put(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api", { method: "PUT", body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.resetAllMocks();
  model.update.mockImplementation(async ({ data }) => ({ id: "1", ...data }));
});

describe("Japanese copies on edit", () => {
  type ItemRoute = (request: NextRequest, ctx: typeof context) => Promise<Response>;

  it.each([
    [
      "experience",
      putExperience,
      { role: "R", description: "Old", highlights: ["a", "secret"] },
      { role: "R", description: "", highlights: ["a"] },
      { highlightsJa: [] },
    ],
    [
      "education",
      putEducation,
      { degree: "D", achievements: "Old" },
      { degree: "D", achievements: "" },
      { achievementsJa: null },
    ],
    [
      "project",
      putProject,
      { slug: "p", title: "T", problem: "Old" },
      { title: "T", problem: "" },
      { problemJa: null },
    ],
    [
      "blog post",
      putPost,
      { slug: "p", title: "T", content: "Old" },
      { title: "T", content: "New" },
      { contentJa: null },
    ],
  ] as [
    string,
    ItemRoute,
    Record<string, unknown>,
    Record<string, unknown>,
    Record<string, unknown>,
  ][])(
    "should clear the changed %s text and keep the rest",
    async (name, route, stored, edit, cleared) => {
      const body = { ...edit };
      if (name === "experience") delete body.description;
      model.findUnique.mockResolvedValue({ id: "1", ...stored });
      expect((await route(put(body), context)).status).toBe(200);
      const { data } = model.update.mock.calls[0][0];
      expect(data).toMatchObject(cleared);
      for (const kept of ["roleJa", "degreeJa", "titleJa"]) expect(data).not.toHaveProperty(kept);
    }
  );

  it("should clear the hero buttons only when they really changed", async () => {
    const button = { label: "Hi", url: "/x", variant: "primary" };
    // Postgres jsonb does not keep key order.
    const storedButton = { url: "/x", label: "Hi", variant: "primary" };
    model.findFirst.mockResolvedValue({
      id: "1",
      headline: "H",
      bio: "B",
      ctaButtons: [storedButton],
    });

    await putHero(put({ headline: "H", bio: "B", ctaButtons: [button] }));
    expect(model.upsert.mock.calls[0][0].update).not.toHaveProperty("ctaButtonsJa");

    await putHero(put({ headline: "H", bio: "B", ctaButtons: [] }));
    expect(model.upsert.mock.calls[1][0].update).toHaveProperty("ctaButtonsJa");
  });

  it("should clear changed about and settings text", async () => {
    const stored = { id: "default", heading: "Old", subheading: "S", siteDescription: "Old" };
    model.findUnique.mockResolvedValue(stored);
    model.findFirst.mockResolvedValue(stored);

    await putAbout(put({ heading: "New", subheading: "S" }));
    expect(model.upsert.mock.calls[0][0].update).toMatchObject({ headingJa: null });
    expect(model.upsert.mock.calls[0][0].update).not.toHaveProperty("subheadingJa");

    await putSettings(put({ siteName: "Site", email: "a@example.com", siteDescription: "" }));
    expect(model.upsert.mock.calls[1][0].update).toMatchObject({ siteDescriptionJa: null });
  });
});

describe("page refresh on edit", () => {
  it("should refresh both addresses when a project's address changes", async () => {
    model.findUnique.mockImplementation(async ({ where }) =>
      where.id ? { id: "1", slug: "old-slug", title: "T" } : null
    );
    await putProject(put({ slug: "new-slug" }), context);
    for (const path of ["/projects/old-slug", "/projects/new-slug"]) {
      expect(revalidatePathMock).toHaveBeenCalledWith(path);
      expect(revalidatePathMock).toHaveBeenCalledWith(`${path}/opengraph-image`);
    }
  });

  it.each([
    ["edited", () => putProject(put({ title: "New" }), context)],
    [
      "deleted",
      () => deleteProject(new NextRequest("http://localhost/api", { method: "DELETE" }), context),
    ],
  ])("should refresh neighbouring pages and the sitemap when a project is %s", async (_n, act) => {
    model.findUnique.mockResolvedValue({ id: "1", slug: "p", title: "Old" });
    expect((await act()).status).toBeLessThan(300);
    expect(revalidatePathMock).toHaveBeenCalledWith("/(public)/projects/[slug]", "page");
    expect(revalidatePathMock).toHaveBeenCalledWith("/sitemap.xml");
  });

  it("should refresh every page when the settings change", async () => {
    await putSettings(put({ siteName: "Site", email: "a@example.com" }));
    expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
  });
});

describe("DELETE /api/skills/[id]", () => {
  it("should not delete stored files named by the skill's icon address", async () => {
    vi.stubEnv("NEXT_PUBLIC_CLOUDFRONT_URL", "https://cdn.example.com");
    model.findUnique.mockResolvedValue({
      id: "1",
      iconUrl: "https://cdn.example.com/resume/resume_latest.pdf",
    });
    const request = new NextRequest("http://localhost/api", { method: "DELETE" });
    expect((await deleteSkill(request, context)).status).toBe(204);
    expect(model.delete).toHaveBeenCalledOnce();
    expect(deleteObjectsMock).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});

describe("Files of removed content", () => {
  const FILE = "https://cdn.example.com/education/1/doc_a.pdf";
  const remove = () => new NextRequest("http://localhost/api", { method: "DELETE" });

  it("should offer the education document for deletion when the record is deleted", async () => {
    model.findUnique.mockResolvedValue({ id: "1", documentUrl: FILE });
    expect((await deleteEducation(remove(), context)).status).toBe(204);
    expect(deleteUnusedAssetMock).toHaveBeenCalledWith(FILE, null, expect.any(Function));
  });

  it("should offer the old resume, and keep it only while a plain link uses it", async () => {
    const old = "https://cdn.example.com/resume/resume_a.pdf";
    model.findFirst.mockResolvedValue({ id: "1", resumeUrl: old });
    const button = { label: "CV", url: old, variant: "primary" };
    for (const [type, used] of [
      ["resume", false],
      ["link", true],
    ] as const) {
      deleteUnusedAssetMock.mockClear();
      model.upsert.mockResolvedValue({ id: "1", resumeUrl: "" });
      await putHero(
        put({ headline: "h", bio: "b", resumeUrl: "", ctaButtons: [{ ...button, type }] })
      );
      const [before, after, isStillUsed] = deleteUnusedAssetMock.mock.calls[0];
      expect([before, after]).toEqual([old, ""]);
      expect(await isStillUsed(old)).toBe(used);
    }
  });

  it("should delete a post before its images, and still succeed if storage fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    model.findUnique.mockResolvedValue({ id: "1", slug: "s", featuredImage: FILE });
    deleteObjectsMock.mockRejectedValue(new Error("storage down"));
    expect((await deletePost(remove(), context)).status).toBe(204);
    expect(model.delete.mock.invocationCallOrder[0]).toBeLessThan(
      deleteObjectsMock.mock.invocationCallOrder[0]
    );
    expect(deleteUnusedAssetMock).toHaveBeenCalledWith(FILE, null, expect.any(Function));
  });
});

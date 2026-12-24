// @vitest-environment node
//
// Imports must not publish hidden rows, guess between duplicates, leave removed
// text in the Japanese copy, or leave old pages cached. Prisma is mocked narrowly
// because the logic under test is what the routes send to it.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { model, revalidatePathMock } = vi.hoisted(() => ({
  model: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  },
  revalidatePathMock: vi.fn(),
}));

vi.mock("@/app/api/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ success: true }),
  getClientIp: () => "127.0.0.1",
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/prisma-client", () => {
  const client = {
    experience: model,
    education: model,
    certification: model,
    skill: model,
    project: model,
    blogPost: model,
    hero: model,
    aboutPage: model,
    siteSettings: model,
  };
  return {
    prisma: { ...client, $transaction: (fn: (tx: unknown) => Promise<void>) => fn(client) },
  };
});

import { POST as importAbout } from "./about/import/route";
import { POST as importUnified } from "./admin/import/unified/route";
import { POST as importBlog } from "./blog/import/route";
import { POST as importCertifications } from "./certifications/import/route";
import { POST as importEducation } from "./education/import/route";
import { POST as importExperience } from "./experience/import/route";
import { POST as importHero } from "./hero/import/route";
import { POST as importProjects } from "./projects/import/route";
import { POST as importSettings } from "./settings/import/route";
import { POST as importSkills } from "./skills/import/route";

type Route = (request: NextRequest) => Promise<Response>;

function post(route: Route, body: unknown): Promise<Response> {
  return route(
    new NextRequest("http://localhost/api/import", { method: "POST", body: JSON.stringify(body) })
  );
}

const items: Record<string, Record<string, unknown>> = {
  experience: {
    company: "Acme",
    role: "Engineer",
    startDate: "2024-01-01",
    description: "New text",
  },
  education: { institution: "Uni", degree: "BSc", achievements: "New text" },
  certifications: { name: "Cert", issuer: "Issuer", dateEarned: "2024-01-01" },
  skills: { name: "TypeScript", category: "Language" },
  projects: {
    title: "Project",
    slug: "my-project",
    shortDescription: "Short",
    description: "New text",
    techTags: ["TS"],
    status: "DRAFT",
  },
  blog: { title: "Post", slug: "my-post", content: "New text", excerpt: "Ex", status: "DRAFT" },
};

const hideable: [string, Route][] = [
  ["experience", importExperience],
  ["education", importEducation],
  ["certifications", importCertifications],
  ["skills", importSkills],
];

/** Runs the same rows through the per-entity route and the unified route. */
const variants = hideable.flatMap(([entity, route]) => [
  [
    `${entity} import`,
    entity,
    (mode: string, rows = [items[entity]]) => post(route, { mode, items: rows }),
  ] as const,
  [
    `unified ${entity} import`,
    entity,
    (mode: string, rows = [items[entity]]) => post(importUnified, { mode, [entity]: rows }),
  ] as const,
]);

beforeEach(() => {
  vi.resetAllMocks();
  model.findMany.mockResolvedValue([]);
  model.findFirst.mockResolvedValue(null);
});

describe.each(variants)("%s", (_name, entity, run) => {
  it("should leave visibility and order alone when the file does not mention them", async () => {
    model.findMany.mockResolvedValue([{ id: "hidden-row", visible: false }]);
    model.findFirst.mockResolvedValue({ id: "hidden-row", visible: false });
    expect((await run("upsert")).status).toBe(200);
    const { data } = model.update.mock.calls[0][0];
    expect(data.visible).toBeUndefined();
    expect(data.displayOrder).toBeUndefined();
    expect(data.highlights).toBeUndefined();
    expect(data.techTags).toBeUndefined();
  });

  it("should refuse to guess when two stored rows match", async () => {
    model.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    model.findFirst.mockResolvedValue({ id: "a" });
    expect((await run("upsert")).status).toBe(409);
    expect(model.update).not.toHaveBeenCalled();
  });

  it("should still skip duplicates in create mode", async () => {
    model.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    model.findFirst.mockResolvedValue({ id: "a" });
    expect((await run("create")).status).toBe(200);
    expect(model.create).not.toHaveBeenCalled();
  });

  it("should store nothing when two rows in the file share a key", async () => {
    const hidden = { ...items[entity], visible: false };
    const visible = { ...items[entity], visible: true };
    expect((await run("upsert", [hidden, visible])).status).toBe(409);
    expect(model.create).not.toHaveBeenCalled();
    expect(model.update).not.toHaveBeenCalled();
  });

  it("should create a row that does not exist yet", async () => {
    expect((await run("upsert")).status).toBe(200);
    expect(model.create).toHaveBeenCalledOnce();
  });
});

describe("Japanese copies on import", () => {
  const stored = {
    experience: {
      id: "1",
      role: "Engineer",
      description: "Old text",
      highlights: ["Kept"],
      roleJa: "r",
    },
    projects: { id: "1", title: "Project", shortDescription: "Short", description: "Old text" },
    blog: { id: "1", title: "Post", content: "Old text", excerpt: "Ex" },
  };

  it.each([
    ["experience", importExperience, stored.experience, { descriptionJa: null }, "roleJa"],
    ["projects", importProjects, stored.projects, { descriptionJa: null }, "titleJa"],
    ["blog", importBlog, stored.blog, { contentJa: null }, "titleJa"],
  ] as [string, Route, Record<string, unknown>, Record<string, unknown>, string][])(
    "should clear only the changed %s text",
    async (entity, route, existing, cleared, untouched) => {
      for (const request of [
        () => post(route, { mode: "upsert", items: [items[entity]] }),
        () => post(importUnified, { mode: "upsert", [entity]: [items[entity]] }),
      ]) {
        model.update.mockClear();
        model.findMany.mockResolvedValue([existing]);
        model.findFirst.mockResolvedValue(existing);
        expect((await request()).status).toBe(200);
        const { data } = model.update.mock.calls[0][0];
        expect(data).toMatchObject(cleared);
        expect(data).not.toHaveProperty(untouched);
      }
    }
  );

  it.each([
    ["hero", importHero, { headline: "Same", bio: "New" }, { headline: "Same", bio: "Old" }],
    [
      "about",
      importAbout,
      { heading: "New", subheading: "Same" },
      { heading: "Old", subheading: "Same" },
    ],
    [
      "settings",
      importSettings,
      { siteName: "Site", email: "a@example.com", siteDescription: "New" },
      { siteDescription: "Old" },
    ],
  ] as [string, Route, Record<string, unknown>, Record<string, unknown>][])(
    "should clear the changed %s text",
    async (entity, route, body, existing) => {
      const jaField = { hero: "bioJa", about: "headingJa", settings: "siteDescriptionJa" }[entity]!;
      for (const request of [
        () => post(route, body),
        () => post(importUnified, { mode: "upsert", [entity]: body }),
      ]) {
        model.upsert.mockClear();
        model.findFirst.mockResolvedValue({ id: "default", ...existing });
        expect((await request()).status).toBe(200);
        expect(model.upsert.mock.calls[0][0].update).toHaveProperty(jaField, null);
      }
    }
  );
});

describe("page refresh after import", () => {
  it.each([
    ["projects", importProjects, "/projects/my-project"],
    ["blog", importBlog, "/blog/my-post"],
  ] as [string, Route, string][])(
    "should refresh the %s detail page and its share image",
    async (entity, route, path) => {
      model.findMany.mockResolvedValue([{ id: "1" }]);
      model.findFirst.mockResolvedValue({ id: "1" });
      for (const request of [
        () => post(route, { mode: "upsert", items: [items[entity]] }),
        () => post(importUnified, { mode: "upsert", [entity]: [items[entity]] }),
      ]) {
        revalidatePathMock.mockClear();
        expect((await request()).status).toBe(200);
        expect(revalidatePathMock).toHaveBeenCalledWith(path);
        expect(revalidatePathMock).toHaveBeenCalledWith(`${path}/opengraph-image`);
        expect(revalidatePathMock).toHaveBeenCalledWith("/sitemap.xml");
        // Neighbouring project pages show this project's title.
        if (entity === "projects") {
          expect(revalidatePathMock).toHaveBeenCalledWith("/(public)/projects/[slug]", "page");
        }
      }
    }
  );

  it("should refresh every page after a settings import", async () => {
    const settings = { siteName: "Site", email: "a@example.com" };
    for (const request of [
      () => post(importSettings, settings),
      () => post(importUnified, { mode: "upsert", settings }),
    ]) {
      revalidatePathMock.mockClear();
      expect((await request()).status).toBe(200);
      expect(revalidatePathMock).toHaveBeenCalledWith("/", "layout");
    }
  });
});

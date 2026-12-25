// @vitest-environment node
//
// Anonymous callers must never list drafts or hidden rows. Prisma is mocked
// narrowly because the logic under test is the auth gate and the `where` filter.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { model, cookieGet } = vi.hoisted(() => ({
  model: { findMany: vi.fn(), count: vi.fn() },
  cookieGet: vi.fn(),
}));

vi.mock("@/lib/prisma-client", () => ({
  Prisma: {},
  prisma: {
    blogPost: model,
    project: model,
    experience: model,
    education: model,
    certification: model,
    skill: model,
    apiKey: {
      findUnique: vi.fn(async () => ({ id: "key-1", createdAt: new Date() })),
      update: vi.fn(async () => ({})),
    },
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: cookieGet }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET as getPosts } from "./blog/route";
import { GET as getCertifications } from "./certifications/route";
import { GET as getEducation } from "./education/route";
import { GET as getExperience } from "./experience/route";
import { GET as getProjects } from "./projects/route";
import { GET as getSkills } from "./skills/route";

type Handler = (request: NextRequest) => Promise<Response>;

function call(handler: unknown, query: string, authed = false) {
  const headers: Record<string, string> = authed ? { Authorization: "Bearer dummy-key" } : {};
  return (handler as Handler)(new NextRequest(`http://localhost/api/list${query}`, { headers }));
}

beforeEach(() => {
  model.findMany.mockReset().mockResolvedValue([]);
  model.count.mockReset().mockResolvedValue(0);
  cookieGet.mockReset().mockReturnValue(undefined);
});

describe.each([
  ["experience", getExperience],
  ["education", getEducation],
  ["certifications", getCertifications],
  ["skills", getSkills],
])("GET /api/%s visible filter", (_name, handler) => {
  it.each(["?visible=false", "?visible=0", "?visible=", "?visible=all"])(
    "should reject an anonymous %s request without querying",
    async (query) => {
      const res = await call(handler, query);
      expect(res.status).toBe(401);
      expect(model.findMany).not.toHaveBeenCalled();
    }
  );

  it.each(["", "?visible=true"])(
    "should return only visible rows to anonymous callers for '%s'",
    async (query) => {
      const res = await call(handler, query);
      expect(res.status).toBe(200);
      expect(model.findMany.mock.calls[0][0].where).toEqual({ visible: true });
    }
  );

  it("should let an authenticated caller list hidden or all rows", async () => {
    expect((await call(handler, "?visible=false", true)).status).toBe(200);
    expect((await call(handler, "?visible=all", true)).status).toBe(200);
    expect(model.findMany.mock.calls.map(([args]) => args.where)).toEqual([{ visible: false }, {}]);
  });
});

describe("GET /api/blog status filter", () => {
  it.each(["?status=DRAFT", "?status=all", "?status=unknown"])(
    "should reject an anonymous %s request without querying",
    async (query) => {
      const res = await call(getPosts, query);
      expect(res.status).toBe(401);
      expect(model.findMany).not.toHaveBeenCalled();
    }
  );

  it("should return only published posts to anonymous callers", async () => {
    expect((await call(getPosts, "")).status).toBe(200);
    expect(model.findMany.mock.calls[0][0].where).toEqual({ status: "PUBLISHED" });
  });

  it("should let an authenticated caller list drafts or all posts", async () => {
    expect((await call(getPosts, "?status=DRAFT", true)).status).toBe(200);
    expect((await call(getPosts, "?status=all", true)).status).toBe(200);
    expect(model.findMany.mock.calls.map(([args]) => args.where)).toEqual([
      { status: "DRAFT" },
      {},
    ]);
  });

  it("should return 400 for an unknown status from an authenticated caller", async () => {
    expect((await call(getPosts, "?status=unknown", true)).status).toBe(400);
    expect(model.findMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/projects", () => {
  it.each(["DRAFT", "all", "draft"])(
    "should reject an anonymous status=%s request without querying",
    async (status) => {
      expect((await call(getProjects, `?status=${status}`)).status).toBe(401);
      expect(model.findMany).not.toHaveBeenCalled();
    }
  );

  it("should answer 400 for an unknown status", async () => {
    expect((await call(getProjects, "?status=draft", true)).status).toBe(400);
  });

  it("should cap the page size", async () => {
    expect((await call(getProjects, "?limit=100000")).status).toBe(200);
    expect(model.findMany.mock.calls[0][0]).toMatchObject({
      where: { status: "PUBLISHED" },
      take: 100,
    });
  });
});

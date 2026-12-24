import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockFetch = vi.fn();

vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/prisma-client", () => ({
  prisma: {},
  Prisma: { JsonNull: "DbNull" },
}));
vi.mock("@/app/api/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true }),
  getClientIp: vi.fn().mockReturnValue("127.0.0.1"),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("translate route - prompt caching", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    process.env.ANTHROPIC_API_KEY = "test-key";
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("sends system prompt as array with cache_control", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          content: [{ type: "text", text: '{"heading":"テスト"}' }],
        }),
    });

    const { POST } = await import("./route");

    const request = new Request("http://localhost:3000/api/admin/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "settings" }),
    });

    const { prisma } = await import("@/lib/prisma-client");
    (prisma as unknown as Record<string, unknown>).siteSettings = {
      findUnique: vi.fn().mockResolvedValue({
        id: "default",
        siteDescription: "Test description",
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };

    await POST(request as never);

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");

    const body = JSON.parse(options.body);
    expect(body.system).toEqual([
      {
        type: "text",
        text: expect.stringContaining("translating a personal portfolio"),
        cache_control: { type: "ephemeral" },
      },
    ]);
  });
});

describe("translate route - removed or incomplete text", () => {
  const project = {
    id: "p1",
    slug: "p1",
    title: "Title",
    shortDescription: "Short",
    description: "Text",
    problem: "",
    solution: null,
    role: null,
  };

  function reply(value: unknown) {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: [{ type: "text", text: JSON.stringify(value) }] }),
    });
  }

  async function translate(body: unknown) {
    const { POST } = await import("./route");
    const request = new Request("http://localhost:3000/api/admin/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await (await POST(request as never)).json()).data;
  }

  async function mockModel(name: string, model: Record<string, unknown>) {
    const { prisma } = await import("@/lib/prisma-client");
    (prisma as unknown as Record<string, unknown>)[name] = model;
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rateLimit } = await import("@/lib/rate-limit");
    vi.mocked(rateLimit).mockResolvedValue({ success: true, remaining: 1, resetTime: 0 });
    process.env.ANTHROPIC_API_KEY = "test-key";
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("should clear the Japanese site description when the English one is empty", async () => {
    const update = vi.fn();
    const findUnique = vi
      .fn()
      .mockResolvedValue({ id: "default", siteDescription: "", siteDescriptionJa: "old" });
    await mockModel("siteSettings", { findUnique, update });
    await translate({ target: "settings" });
    expect(update.mock.calls[0][0].data).toEqual({ siteDescriptionJa: null });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("should not save or count a reply with a missing or over-long field", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    await mockModel("project", { findFirst: vi.fn().mockResolvedValue(project), updateMany });
    const complete = { title: "T", shortDescription: "S", description: "D" };

    reply({ ...complete, title: undefined });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(0);
    reply({ ...complete, description: "x".repeat(10_001) });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("should store nothing for a field that is empty in English", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    await mockModel("project", { findFirst: vi.fn().mockResolvedValue(project), updateMany });
    reply({ title: "T", shortDescription: "S", description: "D", problem: "invented" });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(1);
    expect(updateMany.mock.calls[0][0].data).toMatchObject({ titleJa: "T", problemJa: null });
  });

  it("should skip an experience row with a missing field", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const row = { role: "R", description: "D", highlights: ["h"] };
    await mockModel("experience", {
      findMany: vi.fn().mockResolvedValue([
        { id: "a", ...row },
        { id: "b", ...row },
      ]),
      updateMany,
    });
    reply([
      { id: "a", ...row },
      { id: "b", role: "R", highlights: ["h"] },
    ]);
    expect((await translate({ target: "experience" })).experience).toBe(1);
    expect(updateMany).toHaveBeenCalledOnce();
  });

  describe("text edited while the model is working", () => {
    const experience = { id: "1", role: "R", description: "SECRET", highlights: ["h"] };
    const about = {
      heading: "H",
      subheading: "SECRET",
      profileTitle: null,
      introHeadline: null,
      introBio: null,
    };
    const post = { id: "1", slug: "p", title: "T", content: "SECRET", excerpt: "E" };

    it.each([
      ["hero", "hero", "hero", { id: "1", headline: "H", bio: "SECRET", updatedAt: new Date(1) }],
      ["about", "about", "aboutPage", { id: "default", ...about }],
      ["settings", "settings", "siteSettings", { id: "default", siteDescription: "SECRET" }],
      ["project", "projects", "project", { ...project, description: "SECRET" }],
      ["blogPost", "blog", "blogPost", post],
      ["experience", "experience", "experience", experience],
      ["education", "education", "education", { id: "1", degree: "D", achievements: "SECRET" }],
    ])("should not write or count the %s translation", async (target, countKey, name, stored) => {
      // Applies the write only when every condition still matches the stored row.
      const current: Record<string, unknown> = { ...stored };
      const value = (c: unknown) =>
        c && typeof c === "object" && "equals" in c ? (c as { equals: unknown }).equals : c;
      const updateMany = vi.fn(async ({ where, data }) => {
        const matches = Object.entries(where).every(
          ([k, c]) => JSON.stringify(value(c)) === JSON.stringify(current[k])
        );
        if (matches) Object.assign(current, data);
        return { count: matches ? 1 : 0 };
      });
      await mockModel(name, {
        findFirst: vi.fn(async () => stored),
        findUnique: vi.fn(async () => stored),
        findMany: vi.fn(async () => [stored]),
        updateMany,
      });
      const isList = target === "experience" || target === "education";
      const answer = { ...stored, subheadline: "" };

      reply(isList ? [answer] : answer);
      expect((await translate({ target, id: "p1" }))[countKey]).toBe(1);

      const secret = Object.keys(stored).find(
        (k) => (stored as Record<string, unknown>)[k] === "SECRET"
      )!;
      for (const key of Object.keys(current)) if (key.endsWith("Ja")) delete current[key];
      mockFetch.mockImplementationOnce(async () => {
        current[secret] = "clean";
        if ("updatedAt" in current) current.updatedAt = new Date(2);
        const text = JSON.stringify(isList ? [answer] : answer);
        return { ok: true, json: async () => ({ content: [{ type: "text", text }] }) };
      });
      expect((await translate({ target, id: "p1" }))[countKey]).toBe(0);
      expect(JSON.stringify(current)).not.toContain("SECRET");
    });
  });
});

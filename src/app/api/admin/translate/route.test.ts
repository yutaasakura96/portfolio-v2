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
      update: vi.fn().mockResolvedValue({}),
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
    const update = vi.fn();
    await mockModel("project", { findFirst: vi.fn().mockResolvedValue(project), update });
    const complete = { title: "T", shortDescription: "S", description: "D" };

    reply({ ...complete, title: undefined });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(0);
    reply({ ...complete, description: "x".repeat(10_001) });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it("should store nothing for a field that is empty in English", async () => {
    const update = vi.fn();
    await mockModel("project", { findFirst: vi.fn().mockResolvedValue(project), update });
    reply({ title: "T", shortDescription: "S", description: "D", problem: "invented" });
    expect((await translate({ target: "project", id: "p1" })).projects).toBe(1);
    expect(update.mock.calls[0][0].data).toMatchObject({ titleJa: "T", problemJa: null });
  });

  it("should skip an experience row with a missing field", async () => {
    const update = vi.fn();
    const row = { role: "R", description: "D", highlights: ["h"] };
    await mockModel("experience", {
      findMany: vi.fn().mockResolvedValue([
        { id: "a", ...row },
        { id: "b", ...row },
      ]),
      update,
    });
    reply([
      { id: "a", ...row },
      { id: "b", role: "R", highlights: ["h"] },
    ]);
    expect((await translate({ target: "experience" })).experience).toBe(1);
    expect(update).toHaveBeenCalledOnce();
  });
});

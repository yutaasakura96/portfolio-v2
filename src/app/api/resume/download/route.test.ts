// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findFirst, fetchMock } = vi.hoisted(() => ({ findFirst: vi.fn(), fetchMock: vi.fn() }));
vi.mock("@/lib/prisma-client", () => ({ prisma: { hero: { findFirst } } }));

import { heroUpdateSchema } from "@/lib/validations/hero";
import { GET } from "./route";

const GOOD_URL = "https://cdn.example.com/resume/resume_latest.pdf";
const BAD_URLS = [
  "http://127.0.0.1:3000/resume/x.pdf",
  "http://cdn.example.com/resume/x.pdf",
  "https://evil.example/resume/x.pdf",
  "https://cdn.example.com.evil.example/resume/x.pdf",
  "https://cdn.example.com@evil.example/resume/x.pdf",
  "https://cdn.example.com/projects/x.pdf",
  "https://cdn.example.com/resume/../projects/x.pdf",
];

function download(): Promise<Response> {
  return GET(new NextRequest("http://localhost/api/resume/download"));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NEXT_PUBLIC_CLOUDFRONT_URL", "https://cdn.example.com");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response("%PDF"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/resume/download", () => {
  it("should return the resume and refuse redirects", async () => {
    findFirst.mockResolvedValue({ resumeUrl: GOOD_URL });
    const response = await download();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "error" });
  });

  it.each(BAD_URLS)("should not fetch %s", async (resumeUrl) => {
    findFirst.mockResolvedValue({ resumeUrl });
    expect((await download()).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("should return 502 when the file host fails or redirects", async () => {
    findFirst.mockResolvedValue({ resumeUrl: GOOD_URL });
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect((await download()).status).toBe(502);
  });
});

describe("heroUpdateSchema resumeUrl", () => {
  const hero = { headline: "H", bio: "B" };

  it.each([GOOD_URL, "", undefined])("should accept %s", (resumeUrl) => {
    expect(heroUpdateSchema.safeParse({ ...hero, resumeUrl }).success).toBe(true);
  });

  it.each(BAD_URLS)("should reject %s", (resumeUrl) => {
    expect(heroUpdateSchema.safeParse({ ...hero, resumeUrl }).success).toBe(false);
  });
});

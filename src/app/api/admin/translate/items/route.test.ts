import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => {
  const model = () => ({ findMany: vi.fn(), updateMany: vi.fn() });
  return {
    db: {
      hero: model(),
      aboutPage: model(),
      siteSettings: model(),
      project: model(),
      blogPost: model(),
      experience: model(),
      education: model(),
      apiKey: { findUnique: vi.fn(), update: vi.fn() },
    },
  };
});

vi.mock("@/lib/prisma-client", () => ({ prisma: db, Prisma: { JsonNull: "JsonNull" } }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { revalidatePath } from "next/cache";
import { GET, PUT } from "./route";

const URL_BASE = "http://localhost:3000/api/admin/translate/items";
const headers = { Authorization: "Bearer key" };

const project = {
  id: "p1",
  title: "Title",
  shortDescription: "Short",
  description: "Text",
  problem: "",
  solution: null,
  role: null,
};
const experience = {
  id: "e1",
  company: "Acme",
  role: "Engineer",
  description: "Text",
  highlights: ["one", "two"],
  highlightsJa: [] as string[],
};
const hero = {
  id: "h1",
  headline: "Hi",
  subheadline: null,
  bio: "Bio",
  ctaButtons: [{ label: "Work", url: "/projects", variant: "primary" }],
  updatedAt: new Date(1),
};
const complete = { title: "題名", shortDescription: "短い", description: "本文" };

async function getJob(query = "") {
  const response = await GET(new NextRequest(`${URL_BASE}${query}`, { headers }));
  return { status: response.status, body: await response.json() };
}

async function save(body: unknown, init: { headers?: Record<string, string> } = { headers }) {
  const response = await PUT(
    new NextRequest(URL_BASE, { method: "PUT", body: JSON.stringify(body), ...init })
  );
  return { status: response.status, body: await response.json() };
}

/** Reads the job for a row, as Claude does, and saves a translation of it. */
async function translate(target: string, id: string, translation: unknown) {
  const { sourceHash } = (await getJob(`?target=${target}&id=${id}`)).body.data.item;
  return save({ target, id, sourceHash, translation });
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const model of Object.values(db)) {
    if ("findMany" in model) {
      model.findMany.mockResolvedValue([]);
      model.updateMany.mockResolvedValue({ count: 1 });
    }
  }
  db.apiKey.findUnique.mockResolvedValue({ id: "k1", createdAt: new Date() });
  db.apiKey.update.mockResolvedValue({});
});

describe("translate items route", () => {
  it("should refuse a request without a valid API key", async () => {
    const response = await GET(new NextRequest(URL_BASE));
    expect(response.status).toBe(401);
    db.apiKey.findUnique.mockResolvedValue(null);
    expect((await save({})).status).toBe(401);
    expect(db.project.findMany).not.toHaveBeenCalled();
  });

  describe("GET", () => {
    it("should return the first item with English text but no Japanese", async () => {
      db.project.findMany.mockResolvedValue([
        { ...project, id: "done", titleJa: "a", shortDescriptionJa: "b", descriptionJa: "c" },
        { ...project, titleJa: "題名" },
      ]);
      const { data } = (await getJob()).body;
      expect(data.waiting).toBe(1);
      expect(data.rules).toContain("朝倉優太");
      expect(data.item).toMatchObject({
        target: "project",
        id: "p1",
        source: { title: "Title", solution: "" },
        current: { title: "題名", description: "" },
      });
    });

    it("should return no item when everything is translated", async () => {
      expect((await getJob()).body.data).toMatchObject({ waiting: 0, item: null });
    });

    it("should count a highlight list of another length as waiting", async () => {
      const row = { ...experience, roleJa: "a", descriptionJa: "b", highlightsJa: ["1"] };
      db.experience.findMany.mockResolvedValue([row]);
      expect((await getJob("?target=experience")).body.data.waiting).toBe(1);
      db.experience.findMany.mockResolvedValue([{ ...row, highlightsJa: ["1", "2"] }]);
      expect((await getJob("?target=experience")).body.data.waiting).toBe(0);
    });

    it("should report a hero whose Japanese headline was cleared", async () => {
      const ja = { bioJa: "紹介", ctaButtonsJa: [{ label: "実績" }] };
      db.hero.findMany.mockResolvedValue([{ ...hero, ...ja, headlineJa: null }]);
      expect((await getJob("?target=hero")).body.data.waiting).toBe(1);
      db.hero.findMany.mockResolvedValue([{ ...hero, ...ja, headlineJa: "朝倉優太です！" }]);
      expect((await getJob("?target=hero")).body.data.waiting).toBe(0);
    });

    it("should read only public rows", async () => {
      await getJob();
      expect(db.project.findMany.mock.calls[0][0].where).toMatchObject({ status: "PUBLISHED" });
      expect(db.blogPost.findMany.mock.calls[0][0].where).toMatchObject({ status: "PUBLISHED" });
      expect(db.experience.findMany.mock.calls[0][0].where).toMatchObject({ visible: true });
      expect(db.education.findMany.mock.calls[0][0].where).toMatchObject({ visible: true });
    });

    it("should refuse an unknown id, an unknown target and an id without a target", async () => {
      expect((await getJob("?target=project&id=nope")).status).toBe(404);
      expect((await getJob("?target=message")).status).toBe(400);
      expect((await getJob("?id=p1")).status).toBe(400);
    });
  });

  describe("PUT", () => {
    it("should write only Japanese columns and refresh the site", async () => {
      db.project.findMany.mockResolvedValue([project]);
      const { status } = await translate("project", "p1", {
        ...complete,
        problem: "invented",
        titleJa: "x",
        status: "DRAFT",
      });
      expect(status).toBe(200);
      const { where, data } = db.project.updateMany.mock.calls[0][0];
      expect(where).toMatchObject({ id: "p1", title: "Title" });
      expect(data).toEqual({
        titleJa: "題名",
        shortDescriptionJa: "短い",
        descriptionJa: "本文",
        problemJa: null,
        solutionJa: null,
        roleJa: null,
      });
      expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    });

    it("should keep the link of a hero button and translate its label", async () => {
      db.hero.findMany.mockResolvedValue([hero]);
      expect(
        (
          await translate("hero", "h1", {
            headline: "別の見出し",
            bio: "紹介",
            ctaLabels: ["実績"],
          })
        ).status
      ).toBe(200);
      expect(db.hero.updateMany.mock.calls[0][0].data).toMatchObject({
        headlineJa: "朝倉優太です！",
        ctaButtonsJa: [{ label: "実績", url: "/projects", variant: "primary" }],
      });
    });

    it.each([
      ["a missing field", { ...complete, title: undefined }, "title: missing"],
      ["a blank field", { ...complete, title: " " }, "title: missing"],
      ["a too long field", { ...complete, title: "あ".repeat(201) }, "the limit is 200"],
      ["a list for a text", { ...complete, title: ["題名"] }, "title: missing"],
    ])("should refuse %s and say why", async (_name, translation, reason) => {
      db.project.findMany.mockResolvedValue([project]);
      const { status, body } = await translate("project", "p1", translation);
      expect(status).toBe(400);
      expect(body.error.message).toContain(reason);
      expect(db.project.updateMany).not.toHaveBeenCalled();
    });

    it("should refuse a highlight list of another length", async () => {
      db.experience.findMany.mockResolvedValue([experience]);
      const reply = { role: "技術者", description: "本文", highlights: ["一"] };
      expect((await translate("experience", "e1", reply)).body.error.message).toContain(
        "highlights: must be a list of 2 texts"
      );
    });

    it("should refuse a translation of English text that changed since the job", async () => {
      db.project.findMany.mockResolvedValueOnce([project]);
      db.project.findMany.mockResolvedValueOnce([{ ...project, description: "New" }]);
      expect((await translate("project", "p1", complete)).status).toBe(409);
      expect(db.project.updateMany).not.toHaveBeenCalled();
    });

    it("should report a change that lands during the write", async () => {
      db.project.findMany.mockResolvedValue([project]);
      db.project.updateMany.mockResolvedValue({ count: 0 });
      expect((await translate("project", "p1", complete)).status).toBe(409);
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  });
});

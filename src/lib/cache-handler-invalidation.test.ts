// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HANDLER_PATH = "../../cache-handler.js";
const TAG = "_N_T_/projects/secret";

type Command = [string, ...unknown[]];
type Reply = { result?: unknown; error?: string };
type Handler = {
  fsCache: { get: (key: string) => Promise<unknown> } | null;
  get: (key: string, ctx: unknown) => Promise<{ value: { html: string } } | null>;
  set: (key: string, data: unknown, ctx: unknown) => Promise<void>;
  revalidateTag: (tags: string | string[]) => Promise<void>;
  resetRequestCache: () => void;
};

/** In-memory Redis with switchable failures. */
const redis = {
  hash: new Map<string, string>(),
  strings: new Map<string, string>(),
  ttls: new Map<string, number>(),
  down: false,
  failCommands: new Set<string>(),
};

function run([name, , ...args]: Command, key: string): Reply {
  if (redis.failCommands.has(name)) return { error: "ERR quota exceeded" };
  switch (name) {
    case "HGETALL":
      return { result: [...redis.hash].flat() };
    case "HSETNX": {
      const [field, value] = args as string[];
      if (redis.hash.has(field)) return { result: 0 };
      redis.hash.set(field, value);
      return { result: 1 };
    }
    case "HSET":
      for (let i = 0; i < args.length; i += 2) redis.hash.set(String(args[i]), String(args[i + 1]));
      return { result: 1 };
    case "GET":
      return { result: redis.strings.get(key) ?? null };
    case "SET":
      redis.strings.set(key, String(args[0]));
      redis.ttls.set(key, Number(args[2]));
      return { result: "OK" };
    default:
      return { error: `unknown command ${name}` };
  }
}

/** Loads a fresh copy of the module, like a new Lambda process. */
function newProcess(): Handler {
  delete require.cache[require.resolve(HANDLER_PATH)];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RedisIsrCacheHandler = require(HANDLER_PATH);
  const instance = new RedisIsrCacheHandler({ dev: false, serverDistDir: "/nonexistent/server" });
  instance.buildId = "test-build";
  instance.fsCache = null;
  return instance;
}

function page(html: string) {
  return { kind: "APP_PAGE", html, headers: { "x-next-cache-tags": TAG }, status: 200 };
}

function diskCopy(html: string) {
  return { get: async () => ({ value: page(html), lastModified: Date.now() - 60_000 }) };
}

/** Moves past the manifest poll throttle and the circuit breaker. */
function later() {
  vi.setSystemTime(Date.now() + 15_000);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  vi.stubEnv("NEXT_PHASE", "");
  vi.stubEnv("ISR_CACHE_DISABLE", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  redis.hash.clear();
  redis.strings.clear();
  redis.failCommands.clear();
  redis.down = false;
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    if (redis.down) throw new Error("connect ECONNREFUSED");
    const commands = JSON.parse(init.body) as Command[];
    return Response.json(commands.map((c) => run(c, String(c[1]))));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cache-handler with an unknown invalidation list", () => {
  it("should keep a 404 page for minutes and a real page for days", async () => {
    const handler = newProcess();
    await handler.set("/blog/unknown", { ...page("404"), status: 404 }, {});
    await handler.set("/blog/real", page("text"), {});
    const ttl = (name: string) => [...redis.ttls].find(([key]) => key.endsWith(name))?.[1];
    expect(ttl("/blog/unknown")).toBe(600);
    expect(ttl("/blog/real")).toBe(172800);
  });

  it("should not serve the disk copy when Redis is down in a new process", async () => {
    redis.down = true;
    const handler = newProcess();
    handler.fsCache = diskCopy("removed content");
    expect(await handler.get("/projects/secret", {})).toBeNull();
  });

  it("should not serve stored copies when only reading the list fails", async () => {
    const writer = newProcess();
    await writer.get("/projects/secret", {});
    later();
    await writer.set("/projects/secret", page("removed content"), {});
    redis.failCommands.add("HGETALL");

    expect(await newProcess().get("/projects/secret", {})).toBeNull();
  });

  it("should still serve pages this process rendered itself", async () => {
    redis.down = true;
    const handler = newProcess();
    await handler.set("/projects/secret", page("fresh"), {});
    expect((await handler.get("/projects/secret", {}))?.value.html).toBe("fresh");
  });

  it("should discard older copies when the shared list was lost", async () => {
    const writer = newProcess();
    await writer.get("/projects/secret", {});
    later();
    await writer.set("/projects/secret", page("removed content"), {});
    later();
    await writer.revalidateTag(TAG);
    later();
    redis.hash.clear();

    expect(await newProcess().get("/projects/secret", {})).toBeNull();
  });

  it("should share fresh copies between processes when Redis is healthy", async () => {
    const writer = newProcess();
    await writer.get("/projects/secret", {});
    later();
    await writer.set("/projects/secret", page("fresh"), {});

    expect((await newProcess().get("/projects/secret", {}))?.value.html).toBe("fresh");
  });
});

describe("cache-handler with a failed invalidation write", () => {
  it.each([
    ["Redis is down", () => (redis.down = true)],
    ["Redis rejects the write", () => redis.failCommands.add("HSET")],
  ])("should keep and retry the invalidation when %s", async (_name, breakRedis) => {
    const handler = newProcess();
    await handler.get("/projects/secret", {});
    later();
    await handler.set("/projects/secret", page("removed content"), {});
    later();

    breakRedis();
    await handler.revalidateTag(TAG);
    redis.down = false;
    redis.failCommands.clear();
    later();

    expect(await handler.get("/projects/secret", {})).toBeNull();
    expect(redis.hash.has(TAG)).toBe(true);
    expect(await newProcess().get("/projects/secret", {})).toBeNull();
  });

  it("should not overwrite a newer invalidation when retrying", async () => {
    const handler = newProcess();
    await handler.get("/projects/secret", {});
    redis.down = true;
    await handler.revalidateTag(TAG);
    redis.down = false;
    later();
    const newer = String(Date.now());
    redis.hash.set(TAG, newer);
    later();

    await handler.get("/projects/secret", {});
    expect(redis.hash.get(TAG)).toBe(newer);
  });
});

describe("cache-handler with a brief Redis failure", () => {
  it("should save the invalidation before the process ends", async () => {
    const writer = newProcess();
    await writer.get("/projects/secret", {});
    later();
    await writer.set("/projects/secret", page("removed content"), {});
    later();

    redis.down = true;
    const saving = writer.revalidateTag(TAG);
    setTimeout(() => (redis.down = false), 100);
    await saving;

    // No later request reaches `writer`: a new process must already know.
    expect(redis.hash.has(TAG)).toBe(true);
    expect(await newProcess().get("/projects/secret", {})).toBeNull();
  });
});

describe("cache-handler with a render that overlaps an invalidation", () => {
  it("should not serve the late copy, and cache again afterwards", async () => {
    const handler = newProcess();
    await handler.get("/projects/secret", {});
    later();
    await handler.revalidateTag(TAG);
    vi.setSystemTime(Date.now() + 500);
    await handler.set("/projects/secret", page("removed content"), {});
    vi.setSystemTime(Date.now() + 3_000);

    expect(await handler.get("/projects/secret", {})).toBeNull();
    expect(await newProcess().get("/projects/secret", {})).toBeNull();

    vi.setSystemTime(Date.now() + 60_000);
    expect(await newProcess().get("/projects/secret", {})).toBeNull();
    await handler.set("/projects/secret", page("fresh"), {});
    expect((await newProcess().get("/projects/secret", {}))?.value.html).toBe("fresh");
  });
});

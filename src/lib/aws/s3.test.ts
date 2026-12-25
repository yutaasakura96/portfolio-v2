// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMock } = vi.hoisted(() => {
  process.env.S3_BUCKET_NAME = "bucket";
  process.env.NEXT_PUBLIC_CLOUDFRONT_URL = "https://cdn.example.com";
  return { sendMock: vi.fn() };
});
vi.mock("@aws-sdk/client-s3", () => {
  class Command {
    constructor(readonly input: Record<string, string>) {}
  }
  return {
    S3Client: class {
      send = sendMock;
    },
    DeleteObjectCommand: class extends Command {},
    ListObjectsV2Command: class extends Command {},
    PutObjectCommand: class extends Command {},
  };
});
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn() }));

import { deleteFromS3, deleteImageVariants, deleteS3Folder, deleteUnusedAsset } from "./s3";

const unused = async () => false;
const deletedKeys = () => sendMock.mock.calls.map(([command]) => command.input.Key);

beforeEach(() => {
  sendMock.mockReset().mockResolvedValue({});
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://asakurayuta.dev");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("deleteFromS3", () => {
  it("should delete on the live site", async () => {
    await deleteFromS3("blog/a/x.webp");
    expect(deletedKeys()).toEqual(["blog/a/x.webp"]);
  });

  it.each(["http://localhost:3000", ""])(
    "should keep the file when the site is %j",
    async (url) => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", url);
      await deleteFromS3("blog/a/x.webp");
      expect(sendMock).not.toHaveBeenCalled();
    }
  );
});

describe("deleteS3Folder", () => {
  it("should delete nothing outside the live site", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    sendMock.mockResolvedValue({ Contents: [{ Key: "blog/a/x.webp" }] });
    await deleteS3Folder("blog/a/");
    expect(deletedKeys()).not.toContain("blog/a/x.webp");
  });
});

describe("deleteImageVariants", () => {
  it.each([
    ["education/e1/doc_abc.webp", "education/e1/doc_orig_abc.webp"],
    ["certifications/cert_c1_abc.webp", "certifications/cert_orig_c1_abc.webp"],
  ])("should delete %s with its original", async (display, original) => {
    await deleteImageVariants(display);
    expect(deletedKeys()).toEqual([display, original]);
  });
});

describe("deleteUnusedAsset", () => {
  const url = "https://cdn.example.com/resume/resume_a.pdf";

  it("should delete a replaced file", async () => {
    await deleteUnusedAsset(url, "https://cdn.example.com/resume/resume_b.pdf", unused);
    expect(deletedKeys()).toEqual(["resume/resume_a.pdf"]);
  });

  it.each([
    ["unchanged", url, url, unused],
    ["still used elsewhere", url, null, async () => true],
    ["on another host", "https://other.example/resume/a.pdf", null, unused],
    ["on a lookalike host", "https://cdn.example.com.evil.example/a.pdf", null, unused],
    ["empty", "", null, unused],
  ])("should keep a file that is %s", async (_name, before, after, isUsed) => {
    await deleteUnusedAsset(before, after, isUsed);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("should not throw for a malformed address", async () => {
    await expect(
      deleteUnusedAsset("https://cdn.example.com/resume/%zz.pdf", null, unused)
    ).resolves.toBeUndefined();
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("should not throw when storage fails", async () => {
    sendMock.mockRejectedValue(new Error("down"));
    await expect(deleteUnusedAsset(url, null, unused)).resolves.toBeUndefined();
  });
});

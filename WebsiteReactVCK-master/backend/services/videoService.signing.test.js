import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCanonicalQuery,
  generateLearningFileUploadPresignedUrl,
  generateLearningFilePlaybackSignedUrl,
  generateSubmissionUploadPresignedUrl,
  MAX_LEARNING_FILE_SIZE_BYTES,
  normalizeSubmissionMimeType,
} from "./video.service.js";

const R2_TEST_ENV = {
  R2_ACCOUNT_ID: "test-account",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  R2_BUCKET_NAME: "test-bucket",
  R2_S3_ENDPOINT: "https://test-account.r2.cloudflarestorage.com",
};

test("R2 canonical query uses encoded ASCII order", () => {
  assert.equal(
    buildCanonicalQuery({
      "response-content-type": "application/pdf",
      "X-Amz-Date": "20261015T120000Z",
      "response-content-disposition": "inline; filename=\"paper.pdf\"",
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    }),
    "X-Amz-Algorithm=AWS4-HMAC-SHA256"
      + "&X-Amz-Date=20261015T120000Z"
      + "&response-content-disposition=inline%3B%20filename%3D%22paper.pdf%22"
      + "&response-content-type=application%2Fpdf",
  );
});

test("R2 learning PDF URL signs deterministic inline response overrides", async (t) => {
  const originalEnv = Object.fromEntries(Object.keys(R2_TEST_ENV).map((key) => [key, process.env[key]]));
  const RealDate = globalThis.Date;
  const fixedNow = "2026-10-15T12:00:00.000Z";
  class FixedDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixedNow]));
    }

    static now() {
      return RealDate.parse(fixedNow);
    }
  }

  Object.assign(process.env, R2_TEST_ENV);
  globalThis.Date = FixedDate;
  t.after(() => {
    globalThis.Date = RealDate;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const input = {
    r2Key: "learning-files/42/paper.pdf",
    filename: "exam paper.pdf",
    disposition: "inline",
    mimeType: "application/pdf",
  };
  const first = await generateLearningFilePlaybackSignedUrl(input);
  const second = await generateLearningFilePlaybackSignedUrl(input);
  assert.equal(first.downloadUrl, second.downloadUrl);

  const url = new URL(first.downloadUrl);
  assert.equal(url.searchParams.get("response-content-disposition"), "inline; filename=\"exam paper.pdf\"");
  assert.equal(url.searchParams.get("response-content-type"), "application/pdf");

  const keys = [...url.searchParams.keys()];
  assert.deepEqual(keys, [
    "X-Amz-Algorithm",
    "X-Amz-Credential",
    "X-Amz-Date",
    "X-Amz-Expires",
    "X-Amz-SignedHeaders",
    "response-content-disposition",
    "response-content-type",
    "X-Amz-Signature",
  ]);
});

test("R2 learning file upload accepts 400 MB and rejects larger files", async (t) => {
  const originalEnv = Object.fromEntries(Object.keys(R2_TEST_ENV).map((key) => [key, process.env[key]]));
  Object.assign(process.env, R2_TEST_ENV);
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  assert.equal(MAX_LEARNING_FILE_SIZE_BYTES, 400 * 1024 * 1024);
  const accepted = await generateLearningFileUploadPresignedUrl({
    userId: 42,
    filename: "large-document.pdf",
    mimeType: "application/pdf",
    sizeBytes: MAX_LEARNING_FILE_SIZE_BYTES,
  });
  assert.ok(accepted.uploadUrl.includes("test-bucket/learning-files/42/"));

  await assert.rejects(
    () => generateLearningFileUploadPresignedUrl({
      userId: 42,
      filename: "too-large.pdf",
      mimeType: "application/pdf",
      sizeBytes: MAX_LEARNING_FILE_SIZE_BYTES + 1,
    }),
    /vượt quá 400MB/,
  );
});

test("submission MIME normalization handles aliases, casing, HEIC/JFIF, and empty browser types", async (t) => {
  const originalEnv = Object.fromEntries(Object.keys(R2_TEST_ENV).map((key) => [key, process.env[key]]));
  Object.assign(process.env, R2_TEST_ENV);
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  assert.equal(normalizeSubmissionMimeType("image/jpg", "bai1.jpg"), "image/jpeg");
  assert.equal(normalizeSubmissionMimeType("IMAGE/PJPEG; charset=utf-8", "bai1.JPG"), "image/jpeg");
  assert.equal(normalizeSubmissionMimeType("image/x-png", "bai1.png"), "image/png");
  assert.equal(normalizeSubmissionMimeType("", "IMG_1234.HEIC"), "image/heic");
  assert.equal(normalizeSubmissionMimeType("application/octet-stream", "zalo_photo.jfif"), "image/jpeg");
  assert.equal(normalizeSubmissionMimeType("image/heic-sequence", "live.heic"), "image/heic");
  assert.equal(normalizeSubmissionMimeType("", "scan.avif"), "image/avif");
  assert.equal(normalizeSubmissionMimeType("", "photo.bmp"), "image/bmp");

  const heicUpload = await generateSubmissionUploadPresignedUrl({
    userId: 99,
    filename: "IMG_1234.HEIC",
    mimeType: "",
    sizeBytes: 120_000,
    assetKind: "file",
  });
  assert.equal(heicUpload.mimeType, "image/heic");
  assert.equal(heicUpload.headers["Content-Type"], "image/heic");

  const jfifUpload = await generateSubmissionUploadPresignedUrl({
    userId: 99,
    filename: "zalo.jfif",
    mimeType: "image/jfif",
    sizeBytes: 95_000,
    assetKind: "file",
  });
  assert.equal(jfifUpload.mimeType, "image/jpeg");
  assert.equal(jfifUpload.headers["Content-Type"], "image/jpeg");
});

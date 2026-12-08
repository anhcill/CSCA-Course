import assert from "node:assert/strict";
import test from "node:test";
import { pool } from "../db/connect.js";
import assignmentRouter from "./assignment.router.js";

const R2_TEST_ENV = {
  R2_ACCOUNT_ID: "test-account",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  R2_BUCKET_NAME: "test-bucket",
  R2_S3_ENDPOINT: "https://test-account.r2.cloudflarestorage.com",
};

const routeFor = (router, method, path) => {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods?.[method]);
  assert.ok(layer, `Expected route ${method.toUpperCase()} ${path}`);
  return layer.route;
};

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
});

const withR2Env = (t) => {
  const originalEnv = Object.fromEntries(Object.keys(R2_TEST_ENV).map((key) => [key, process.env[key]]));
  Object.assign(process.env, R2_TEST_ENV);
  t.after(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
};

test("submission upload-url accepts iPhone HEIC and Windows Zalo JFIF with empty/alias MIME types", async (t) => {
  withR2Env(t);
  const oldQuery = pool.query;
  const inserted = [];
  pool.query = async (sql, params) => {
    if (sql.includes("INSERT INTO submission_assets")) {
      inserted.push(params);
      return { rows: [{ id: 100 + inserted.length }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  };
  t.after(() => { pool.query = oldQuery; });

  const handler = routeFor(assignmentRouter, "post", "/submission-assets/upload-url").stack.at(-1).handle;

  const heicRes = response();
  await handler(
    {
      user: { id: 42, role: "user" },
      body: { filename: "IMG_9012.HEIC", mimeType: "", sizeBytes: 420_000, assetKind: "file" },
    },
    heicRes,
  );
  assert.equal(heicRes.statusCode, 201);
  assert.equal(heicRes.body?.data?.mimeType, "image/heic");
  assert.equal(heicRes.body?.data?.headers?.["Content-Type"], "image/heic");
  assert.equal(inserted[0][4], "image/heic");

  const jfifRes = response();
  await handler(
    {
      user: { id: 42, role: "user" },
      body: { filename: "zalo_capture.jfif", mimeType: "application/octet-stream", sizeBytes: 185_000, assetKind: "file" },
    },
    jfifRes,
  );
  assert.equal(jfifRes.statusCode, 201);
  assert.equal(jfifRes.body?.data?.mimeType, "image/jpeg");
  assert.equal(inserted[1][4], "image/jpeg");

  const rejectedRes = response();
  await handler(
    {
      user: { id: 42, role: "user" },
      body: { filename: "malware.exe", mimeType: "application/x-msdownload", sizeBytes: 1024, assetKind: "file" },
    },
    rejectedRes,
  );
  assert.equal(rejectedRes.statusCode, 422);
  assert.equal(rejectedRes.body?.errorCode, "VALIDATION_ERROR");
});

test("submission confirm tolerates minor EXIF size delta and mixed-case R2 content-type", async (t) => {
  withR2Env(t);
  const oldQuery = pool.query;
  const oldFetch = globalThis.fetch;
  let updatedArgs = null;

  pool.query = async (sql, params) => {
    if (sql.includes("SELECT id, original_filename, storage_key")) {
      return {
        rows: [{
          id: 501,
          original_filename: "IMG_001.JPG",
          storage_key: "submissions/42/file/1796600000000_abcd1234_IMG_001.JPG",
          asset_kind: "file",
          mime_type: "image/jpeg",
          size_bytes: 512_000,
          status: "pending",
        }],
      };
    }
    if (sql.includes("UPDATE submission_assets SET status = 'ready'")) {
      updatedArgs = params;
      return {
        rows: [{
          id: 501,
          asset_kind: "file",
          original_filename: "IMG_001.JPG",
          mime_type: params[2],
          size_bytes: params[1],
          status: "ready",
        }],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({
      "content-length": "509120",
      "content-type": "IMAGE/JPEG; charset=utf-8",
    }),
  });
  t.after(() => {
    pool.query = oldQuery;
    globalThis.fetch = oldFetch;
  });

  const handler = routeFor(assignmentRouter, "post", "/submission-assets/:assetId/confirm").stack.at(-1).handle;
  const res = response();
  await handler(
    {
      user: { id: 42, role: "user" },
      params: { assetId: "501" },
      body: { mimeType: "image/jpg", sizeBytes: 512_000 },
    },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body?.success, true);
  assert.deepEqual(updatedArgs, [501, 509120, "image/jpeg"]);
  assert.equal(res.body?.data?.size_bytes, 509120);
  assert.equal(res.body?.data?.mime_type, "image/jpeg");
});

import test from "node:test";
import assert from "node:assert/strict";
import { parseDriveLink, validateDriveVideo, transferDriveVideo } from "./driveVideo.service.js";

test("recognizes file shares and rejects folders and unrelated URLs", () => {
  const id = "1_A-bcde123456789";
  assert.deepEqual(parseDriveLink("https://drive.google.com/file/d/" + id + "/view?resourcekey=a-b"), { id, key: "a-b" });
  assert.equal(parseDriveLink("https://drive.google.com/open?id=" + id).id, id);
  assert.throws(() => parseDriveLink("https://drive.google.com/drive/folders/" + id));
  assert.throws(() => parseDriveLink("https://example.com/file/d/" + id));
});

test("requires a downloadable video within the Bunny size limit", () => {
  const file = { mimeType: "video/mp4", size: "123", capabilities: { canDownload: true } };
  assert.equal(validateDriveVideo(file), 123);
  for (const change of [{ size: 0 }, { size: 11 * 1024 ** 3 }, { mimeType: "text/plain" }, { capabilities: {} }, { trashed: true }])
    assert.throws(() => validateDriveVideo({ ...file, ...change }));
});

test("streams bytes to Bunny and reports short reads or failed uploads", async () => {
  const transfer = (size, status) => transferDriveVideo({
    size, url: "https://www.googleapis.com/drive/v3/files/example?supportsAllDrives=true",
    intent: { libraryId: "123", providerVideoId: "abc" }, headers: { Authorization: "Bearer test" },
    report: async () => {},
    fetchImpl: async (url, options) => {
      if (url.endsWith("&alt=media")) return new Response("video");
      assert.equal(url, "https://video.bunnycdn.com/library/123/videos/abc");
      assert.equal(options.method, "PUT");
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.headers["Content-Length"], String(size));
      let content = "";
      for await (const chunk of options.body) content += Buffer.from(chunk).toString();
      assert.equal(content, "video");
      return Response.json({ success: status === 200 }, { status });
    },
  });
  await transfer(5, 200);
  await assert.rejects(transfer(6, 200), /chưa đủ/);
  await assert.rejects(transfer(5, 500), /Bunny/);
});

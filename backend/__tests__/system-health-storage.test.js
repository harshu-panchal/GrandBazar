import fs from "fs";
import os from "os";
import path from "path";

// uploads roots are resolved from cwd at import time, so switch cwd first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gb-storage-"));
const write = (rel, bytes) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes));
};
write("uploads/media/images/a.jpg", 100);
write("uploads/media/images/b.webp", 50);
write("uploads/media/files/clip.mp4", 400);
write("uploads/media/files/blob.bin", 10);
write("uploads_private/invoices/inv.pdf", 200);
const cwd = process.cwd();
process.chdir(tmp);
const { getStorageReport } = await import("../app/services/admin/systemHealthService.js");
process.chdir(cwd);

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("storage scan totals files by type, folder and root", async () => {
  const s = await getStorageReport({ refresh: true });
  const type = (k) => s.byType.find((t) => t.key === k);
  expect(s.totals).toEqual({ files: 5, bytes: 760 });
  expect(type("image")).toMatchObject({ files: 2, bytes: 150 });
  expect(type("video")).toMatchObject({ files: 1, bytes: 400 });
  expect(type("pdf")).toMatchObject({ files: 1, bytes: 200 });
  expect(type("other")).toMatchObject({ files: 1, bytes: 10 });
  expect(s.byRoot.private).toEqual({ files: 1, bytes: 200 });
  expect(s.byFolder.find((f) => f.key === "public/media/images").files).toBe(2);
  expect(s.largest[0]).toMatchObject({ path: "public/media/files/clip.mp4", bytes: 400 });
  expect(s.growth.at(-1).files).toBe(5);
  expect((await getStorageReport()).cached).toBe(true);
});

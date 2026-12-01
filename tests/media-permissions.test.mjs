import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { isAllowedMediaDocument, isAllowedMediaOrigin } = require("../electron/media-permissions.cjs");

test("media access follows the loaded app document in file mode", () => {
  const expected = "file:///C:/jobuhan/dist/join.html";
  assert.equal(isAllowedMediaDocument(expected, `${expected}?session=1#camera`), true);
  assert.equal(isAllowedMediaOrigin(expected, "null", expected), true);
  assert.equal(isAllowedMediaDocument(expected, "file:///C:/jobuhan/dist/index.html"), false);
  assert.equal(isAllowedMediaOrigin(expected, "null", "file:///C:/jobuhan/dist/index.html"), false);
});

test("media access in dev mode is limited to the configured app document", () => {
  const expected = "http://127.0.0.1:5173/join.html";
  assert.equal(isAllowedMediaDocument(expected, expected), true);
  assert.equal(isAllowedMediaOrigin(expected, "http://127.0.0.1:5173", expected), true);
  assert.equal(isAllowedMediaDocument(expected, "http://127.0.0.1:5173/other.html"), false);
  assert.equal(isAllowedMediaOrigin(expected, "http://localhost:5173", expected), false);
});

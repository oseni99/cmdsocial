import assert from "node:assert/strict";
import test from "node:test";

import { extractSafeLinkPreview } from "./link-preview";

test("detects an explicit https URL", () => {
  assert.deepEqual(extractSafeLinkPreview("Read https://example.com today"), {
    url: "https://example.com/",
    domain: "example.com",
    additionalCount: 0,
  });
});

test("detects an explicit http URL with path and query", () => {
  assert.deepEqual(extractSafeLinkPreview("Open http://example.com/path?x=1"), {
    url: "http://example.com/path?x=1",
    domain: "example.com",
    additionalCount: 0,
  });
});

test("ignores bare domains and www text", () => {
  assert.equal(extractSafeLinkPreview("Visit example.com or www.example.com"), null);
});

test("strips trailing sentence punctuation from the opened URL", () => {
  assert.deepEqual(extractSafeLinkPreview("Read https://example.com/path."), {
    url: "https://example.com/path",
    domain: "example.com",
    additionalCount: 0,
  });
});

test("returns the first URL and counts additional URLs", () => {
  assert.deepEqual(
    extractSafeLinkPreview("One https://one.example then two https://two.example"),
    {
      url: "https://one.example/",
      domain: "one.example",
      additionalCount: 1,
    },
  );
});

test("returns no preview for text without an explicit URL", () => {
  assert.equal(extractSafeLinkPreview("No links here."), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import { getFirstRunChecklist, getFirstRunGuidance } from "./first-run";

test("brand-new workspaces are guided to connect an account first", () => {
  const guidance = getFirstRunGuidance({
    contentCount: 0,
    connectionCount: 0,
  });

  assert.equal(guidance.primaryAction.href, "/connections");
  assert.equal(guidance.secondaryAction?.href, "/content");
});

test("content-first workspaces are guided to connect an account next", () => {
  const guidance = getFirstRunGuidance({
    contentCount: 2,
    connectionCount: 0,
  });

  assert.equal(guidance.primaryAction.href, "/connections");
});

test("connected workspaces with no content are guided to create a post", () => {
  const guidance = getFirstRunGuidance({
    contentCount: 0,
    connectionCount: 1,
  });

  assert.equal(guidance.primaryAction.href, "/content");
});

test("workspaces with content and connections are guided toward publishing", () => {
  const guidance = getFirstRunGuidance({
    contentCount: 3,
    connectionCount: 2,
  });

  assert.equal(guidance.primaryAction.href, "/publishing");
});

test("first-run checklist marks the starter workspace rename as incomplete", () => {
  const checklist = getFirstRunChecklist({
    workspaceName: "default-cmd",
    contentCount: 0,
    connectionCount: 0,
    publicationCount: 0,
  });

  assert.equal(checklist[0]?.id, "rename_workspace");
  assert.equal(checklist[0]?.complete, false);
  assert.equal(checklist[1]?.complete, false);
  assert.equal(checklist[2]?.complete, false);
  assert.equal(checklist[3]?.complete, false);
});

test("first-run checklist marks completed steps from real workspace progress", () => {
  const checklist = getFirstRunChecklist({
    workspaceName: "Acme Studio",
    contentCount: 2,
    connectionCount: 1,
    publicationCount: 3,
  });

  assert.equal(checklist.every((item) => item.complete), true);
});

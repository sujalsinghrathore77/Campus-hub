import { expect, it } from "vitest";
import { reviewEntryLocation } from "./reviewEntry";
it("redirects only the bare read entry and preserves its query", () => {
  expect(reviewEntryLocation(new URL("https://campus.test/"), "GET")).toBe(
    "/demo/start",
  );
  expect(
    reviewEntryLocation(new URL("https://campus.test/?review=1"), "HEAD"),
  ).toBe("/demo/start?review=1");
  expect(
    reviewEntryLocation(new URL("https://campus.test/"), "POST"),
  ).toBeNull();
});
it.each([
  "/api/session",
  "/api/mutations",
  "/callback?code=opaque&state=opaque",
  "/signin-with-chatgpt",
  "/signout-with-chatgpt",
  "/events/real-event",
  "/club/posts/real-event/edit",
  "/book",
  "/volunteer",
  "/demo/",
  "/demo/book",
])("preserves %s", (path) => {
  expect(
    reviewEntryLocation(new URL("https://campus.test" + path), "GET"),
  ).toBeNull();
});

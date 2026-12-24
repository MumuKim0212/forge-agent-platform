/**
 * The build ships one page, `index.html`, and it loads nothing from another origin.
 *
 * Vite copies `public/` into the build as it is, and the API serves the build on the platform's own
 * origin, without a login and without a content policy. A page in there therefore runs its scripts
 * with the visitor's session. The design mockups were in `public/` and load Tailwind from a CDN; they
 * are in `frontend/mockups/` now, which the development server still shows at `/mockups/...`.
 */
import { describe, expect, it } from "vitest";

/** Every page under `frontend/`, as paths only: the glob is lazy and nothing is loaded. */
const PAGES = Object.keys(import.meta.glob(["../../**/*.html", "!../../dist/**"]));

const INDEX = import.meta.glob("../../index.html", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** What a page names with an address of its own: `https://...`, or `//...` on the current scheme. */
function fromElsewhere(html: string): string[] {
  return html.match(/\b(?:src|href)\s*=\s*["']?(?:[a-z][\w+.-]*:)?\/\/[^"'\s>]+/gi) ?? [];
}

describe("what the build ships", () => {
  it("has no page in public/", () => {
    // Without this, a walk that finds nothing would pass for the wrong reason.
    expect(PAGES).toContain("../../index.html");
    expect(PAGES.filter((page) => page.startsWith("../../public/"))).toEqual([]);
  });

  it("loads only the platform's own files from index.html", () => {
    expect(fromElsewhere(`<script src="https://cdn.example/a.js"></script>`)).toHaveLength(1);
    expect(fromElsewhere(`<link rel=stylesheet href=//cdn.example/a.css>`)).toHaveLength(1);
    expect(fromElsewhere(INDEX["../../index.html"])).toEqual([]);
  });
});

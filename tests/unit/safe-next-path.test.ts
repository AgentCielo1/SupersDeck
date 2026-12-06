import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { safeNextPath } from "@/lib/safe-next-path";

// =============================================================================
//  ?next= after sign-in must stay on this site and must never run as a script
// =============================================================================
//  /login did `router.push(params.get("next") || "/")`. Next's app router hands
//  a "javascript:" URL to location.assign(), so /login?next=javascript:… ran the
//  attacker's script on our origin right after sign-in, where the Supabase
//  session cookie is readable. /auth/callback had an inline check that a tab
//  defeated: "/%09/evil.example" parses to "//evil.example", another host.
// =============================================================================

const ORIGIN = "https://app.example";

/** Must come back as exactly the fallback. */
const SCRIPT_SCHEMES = [
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  " javascript:alert(1)",
  "java\tscript:alert(1)",
  "javascript://%0Aalert(1)",
  "data:text/html,<script>alert(1)</script>",
  "vbscript:msgbox(1)",
];

/** Must come back as a path on this site (most fall back to "/"). */
const OTHER_HOSTS = [
  "//evil.example",
  "///evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/.//evil.example",
  "https://evil.example/login",
  "http:evil.example",
  "https:/evil.example",
];

function staysOnSite(result: string, input: string) {
  expect(result.startsWith("/"), input).toBe(true);
  expect(result.startsWith("//"), input).toBe(false);
  expect(new URL(result, ORIGIN).origin, input).toBe(ORIGIN);
}

describe("safeNextPath", () => {
  it("rejects script and data schemes", () => {
    for (const raw of SCRIPT_SCHEMES) expect(safeNextPath(raw), raw).toBe("/");
  });

  it("never returns a path that leaves this site", () => {
    for (const raw of [...SCRIPT_SCHEMES, ...OTHER_HOSTS]) staysOnSite(safeNextPath(raw), raw);
    for (const raw of ["//evil.example", "/\t/evil.example", "/.//evil.example", "https://evil.example/login"]) {
      expect(safeNextPath(raw), raw).toBe("/");
    }
  });

  it("keeps same-site paths, query and hash", () => {
    for (const raw of ["/", "/work-orders/1", "/work-orders/1?x=y#top", "/alerts/a1?ack=1", "/reset-password"]) {
      expect(safeNextPath(raw)).toBe(raw);
    }
  });

  it("uses the fallback for missing or hostile values", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath("javascript:alert(1)", "/work-orders")).toBe("/work-orders");
  });
});

// The real route handler, with only the Supabase code exchange stubbed out.
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { exchangeCodeForSession: async () => ({ error: null }) },
  }),
}));

async function callbackLocation(next: string): Promise<string> {
  const { GET } = await import("@/app/auth/callback/route");
  const res = await GET(
    new NextRequest(`${ORIGIN}/auth/callback?code=test-code&next=${encodeURIComponent(next)}`)
  );
  return res.headers.get("location") ?? "";
}

describe("/auth/callback", () => {
  it("never redirects off-site after exchanging the code", async () => {
    for (const next of [...SCRIPT_SCHEMES, ...OTHER_HOSTS]) {
      expect(new URL(await callbackLocation(next)).origin, next).toBe(ORIGIN);
    }
  });

  it("keeps a same-site next path", async () => {
    expect(await callbackLocation("/work-orders/1?x=y")).toBe(`${ORIGIN}/work-orders/1?x=y`);
  });
});

// /login is a client component this suite cannot render, so pin its wiring:
// every read of the `next` parameter must go straight through safeNextPath.
describe("/login", () => {
  it("only navigates to ?next= through safeNextPath", () => {
    const src = readFileSync(
      fileURLToPath(new URL("../../src/app/login/page.tsx", import.meta.url)),
      "utf8"
    );
    const reads = src.match(/\.get\(\s*["']next["']\s*\)/g) ?? [];
    const wrapped = src.match(/safeNextPath\(\s*\w+\.get\(\s*["']next["']\s*\)\s*\)/g) ?? [];
    expect(reads.length).toBeGreaterThan(0);
    expect(wrapped.length).toBe(reads.length);
  });
});

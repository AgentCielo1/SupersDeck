// =============================================================================
//  safeNextPath — the only way a ?next= value may become a navigation target
// =============================================================================
//  /login and /auth/callback send the user on to `?next=` after sign-in. Taken
//  as given, that is an open redirect, and on /login it is worse: Next's app
//  router hands a "javascript:" URL to location.assign(), which RUNS it on this
//  origin, where the Supabase session cookie is readable (it is not httpOnly).
//
//  One rule: return a path only if it resolves back to exactly the URL it came
//  from, on a fixed made-up origin. That rejects
//    - another site: "//evil.example", "https://evil.example", "/\evil.example",
//      and "/<TAB>/evil.example" (the URL parser strips tabs and newlines);
//    - any other scheme: "javascript:", "data:", "vbscript:";
//    - dot-segments that normalise into "//evil.example" (PestDocket BUG-202).
//  What comes back is the parsed path, never the raw input.
// =============================================================================

const SAME_SITE = "https://same-site.invalid";

export function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  try {
    const first = new URL(raw, SAME_SITE);
    const path = first.pathname + first.search + first.hash;
    return new URL(path, SAME_SITE).href === first.href ? path : fallback;
  } catch {
    return fallback;
  }
}

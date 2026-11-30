// The old API address, quikfly-api.quikfly-api.workers.dev, belongs to the developer's personal Cloudflare account and
// can't move with the rest (docs/cloudflare-move-plan.md). Apps 0.1.18 and older call it, so this Worker stays there
// under the same name and forwards every request, unchanged, to the API in the client's account.
// MAINTENANCE = "1" answers 503 instead, for the few minutes while the database is copied (no write is lost).

/** Same shape as the API's own errors (`{ message }`), so the apps show the text. */
const maintenance = () =>
  new Response(JSON.stringify({ message: "QuikFly is moving to a new server. Please try again in a few minutes." }), {
    status: 503,
    headers: { "content-type": "application/json", "retry-after": "120", "access-control-allow-origin": "*" },
  });

export default {
  async fetch(request, env) {
    if (env.MAINTENANCE === "1") return maintenance();
    const url = new URL(request.url);
    // Method, headers (the sign-in token too) and body go as they came; redirects pass back to the app untouched.
    return fetch(new Request(new URL(url.pathname + url.search, env.TARGET_ORIGIN), request));
  },
};

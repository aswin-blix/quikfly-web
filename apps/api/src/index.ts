import { Hono } from "hono";
import { cors } from "hono/cors";
import { API_PREFIX } from "./config";
import type { AppEnv } from "./env";
import { HttpError } from "./lib/errors";
import { admin } from "./routes/admin";
import { auth } from "./routes/auth";
import { me } from "./routes/me";
import { share } from "./routes/share";
import { tickets } from "./routes/tickets";
import { support } from "./routes/support";
import { vendor } from "./routes/vendor";
import { driver } from "./routes/driver";
import { bookings } from "./routes/bookings";
import { buses } from "./routes/buses";
import { config, rentals, tours } from "./routes/catalog";
import { parcels, track } from "./routes/parcels";
import { offers, quotes } from "./routes/quotes";
import { places } from "./routes/places";
import { privacy } from "./routes/privacy";
import { rides } from "./routes/rides";
import { runScheduled } from "./scheduled";
import { configureMaps } from "./services/google-maps";
import type { Env } from "./env";

const app = new Hono<AppEnv>();

app.use(cors({
  origin: (origin, c) => {
    const allowed = (c.env.ALLOWED_ORIGINS || "*").split(",").map((s: string) => s.trim());
    return allowed.includes("*") ? "*" : allowed.includes(origin) ? origin : null;
  },
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  maxAge: 86400,
}));

// Google Maps reads its key from the env, the same for every request (docs/maps-plan.md).
app.use(async (c, next) => {
  configureMaps(c.env);
  await next();
});

const v1 = new Hono<AppEnv>()
  .get("/health", (c) => c.json({ ok: true }))
  .route("/auth", auth)
  .route("/me", me)
  .route("/config", config)
  .route("/privacy", privacy)
  .route("/share", share)
  .route("/tickets", tickets)
  .route("/support", support)
  .route("/quotes", quotes)
  .route("/offers", offers)
  .route("/places", places)
  .route("/rides", rides)
  .route("/buses", buses)
  .route("/tours", tours)
  .route("/rentals", rentals)
  .route("/bookings", bookings)
  .route("/parcels", parcels)
  .route("/track", track)
  .route("/vendor", vendor)
  .route("/driver", driver)
  .route("/admin", admin);

app.get("/", (c) => c.json({ name: "QuikFly API", version: API_PREFIX.slice(1) }));
app.route(API_PREFIX, v1);

// Every error leaves as `{ message }`, which the website and the app both read.
app.notFound((c) => c.json({ message: "Not found." }, 404));
app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ message: err.message }, err.status);
  console.error(err);
  return c.json({ message: "Something went wrong. Please try again." }, 500);
});

export default {
  fetch: app.fetch,
  // Cron (every minute): ride reminders and push delivery.
  scheduled: (_event: ScheduledController, env: Env, ctx: ExecutionContext) => ctx.waitUntil(runScheduled(env)),
} satisfies ExportedHandler<Env>;

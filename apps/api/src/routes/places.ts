import { Hono } from "hono";
import { MAPS } from "@quikfly/shared";
import type { AppEnv } from "../env";
import { badRequest } from "../lib/errors";
import { jsonBody, optStr, str } from "../lib/validate";
import { resolvePlace, routeBetween, searchPlaces } from "../services/places";

/** A client's search session token (a UUID), passed on to Google so typing and the pick are billed as one. */
const session = (v: string | undefined) => {
  if (v === undefined || v === "") return undefined;
  if (v.length > MAPS.maxSessionLength || !/^[A-Za-z0-9-]+$/.test(v)) throw badRequest('"session" must be a UUID.');
  return v;
};

export const places = new Hono<AppEnv>()
  // `google=1` (clients that can resolve suggestions) adds Google's suggestions after the catalog's matches.
  .get("/", async (c) => c.json(await searchPlaces(c.env.DB, (c.req.query("q") ?? "").slice(0, 100), {
    google: c.req.query("google") === "1", session: session(c.req.query("session")),
  })))
  // A picked Google suggestion (id without its "gq:" prefix) as a place with an id every flow accepts.
  .post("/resolve", async (c) => {
    const body = await jsonBody(c);
    const googleId = str(body, "googleId", MAPS.maxGoogleIdLength);
    if (!/^[A-Za-z0-9_-]+$/.test(googleId)) throw badRequest('"googleId" is not a Google place id.');
    return c.json(await resolvePlace(c.env.DB, googleId, session(optStr(body, "session", MAPS.maxSessionLength))));
  })
  // The road through places in order (ids=a,b,c), to draw on a map. null while Google Maps is off.
  .get("/route", async (c) => {
    const ids = (c.req.query("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.some((id) => id.length > 40)) throw badRequest('"ids" must be place ids.');
    return c.json(await routeBetween(c.env.DB, ids));
  });

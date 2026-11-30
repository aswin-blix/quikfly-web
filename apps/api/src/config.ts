// Tunable API values that are NOT business settings. Business values staff change at runtime
// (fares, surge, bonuses, GST...) live in Settings (packages/shared/src/settings.ts) and the
// `settings` table; simulation constants for rides and buses are in packages/shared/src/pricing.ts.

export const API_PREFIX = "/v1";

export const SESSION_TTL_DAYS = 30;
export const DEFAULT_USER_NAME = "Guest";
export const PHONE_COUNTRY_CODE = "+91";
export const PHONE_DIGITS = 10;

/** Fares, days and coupon expiry are reckoned in Indian time, whatever region the Worker runs in. */
export const BUSINESS_UTC_OFFSET_MIN = 330;

/** Hour of the day (0–23) in India now. */
export const businessHour = (now = Date.now()) => new Date(now + BUSINESS_UTC_OFFSET_MIN * 60_000).getUTCHours();
/** Today's date in India, YYYY-MM-DD. */
export const businessDate = (now = Date.now()) => new Date(now + BUSINESS_UTC_OFFSET_MIN * 60_000).toISOString().slice(0, 10);

export const SERVICE_KEYS = ["bike", "car", "bus", "tours", "rent", "rentals", "parcel"] as const;
export const MAX_BOOKING_LINES = 30;

/** Notification inbox: how many recent notifications GET /me/notifications returns. */
export const NOTIFICATIONS_PAGE = 50;
/** Rows in the QuikFly Credits history (GET /me/credits). */
export const CREDITS_HISTORY = 100;
/** Push (cron): notifications older than this aren't pushed (e.g. when push was switched on later). */
export const PUSH_MAX_AGE_MINUTES = 60;
/** Push (cron): at most this many sends per minute. */
export const PUSH_BATCH = 40;
/** Firebase Cloud Messaging endpoints for the service-account sign-in. */
export const FCM = { tokenUrl: "https://oauth2.googleapis.com/token", scope: "https://www.googleapis.com/auth/firebase.messaging" };
/** Android notifications: the channel the apps create (MainActivity.kt) and the accent (Brand.gold in apps/mobile/lib/theme/tokens.dart). */
export const PUSH_ANDROID = { channelId: "quikfly_updates", color: "#F2C14E" };
/** Longest push token: an FCM token is ~160 chars, a browser PushSubscription JSON (platform "web") up to ~600. */
export const PUSH_TOKEN_MAX = 1000;
/** Browser push: how long the push service keeps an undelivered message for an offline browser (seconds). */
export const WEB_PUSH_TTL_SECONDS = 3600;
/** Staff alerts: how many recent alerts GET /admin/alerts returns. */
export const STAFF_ALERTS_PAGE = 50;

/** Parcels the simulated carrier moves per cron run. Set-based, so this doesn't change the query count. */
export const PARCEL_SIM_BATCH = 20;

/** Accounts past their deletion grace erased per cron run (each run also has the free plan's 50-query cap). */
export const ERASE_BATCH = 20;
/** last_active_at is refreshed at most this often per account (one write a day, not one per request). */
export const ACTIVITY_TOUCH_HOURS = 24;

/**
 * Google Maps endpoints (docs/maps-plan.md). Field masks pick the cheapest SKU that has what we show: Place Details
 * needs `displayName` (Pro); routes ask for distance, time and the polyline only (Essentials). `GOOGLE_MAPS_API_BASE`
 * (env, local tests only) replaces both hosts with a fake server.
 */
export const GOOGLE_MAPS = {
  placesBase: "https://places.googleapis.com",
  routesBase: "https://routes.googleapis.com",
  autocompleteMask: "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat",
  detailsMask: "id,displayName,shortFormattedAddress,location",
  routesMask: "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
  regionCodes: ["in"],
  /** Address parts left out of a place's area, since every place is in the city (the apps add ", Chennai"). */
  areaNoise: /^(chennai|tamil nadu|india|\d{6}|tamil nadu \d{6})$/i,
};

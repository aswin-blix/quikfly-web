-- Google Maps (docs/maps-plan.md). Places picked from Google search, stored once per Google place so every flow can
-- load them by id like catalog places. Public places only: no user id here (a rider's link to one is saved_places).
CREATE TABLE geo_places (
  id TEXT PRIMARY KEY,               -- gp_…, what bookings, rides and saved places hold
  google_id TEXT NOT NULL UNIQUE,    -- Google's place id
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  x REAL NOT NULL,                   -- the same point on the city map (toMapPoint)
  y REAL NOT NULL,
  created_at TEXT NOT NULL
);

-- Road distance between places (Routes API), so a quote and its booking use the same km and each route is paid once.
CREATE TABLE geo_routes (
  route_key TEXT PRIMARY KEY,        -- place ids joined by '>' (pickup, stops…, drop)
  km REAL NOT NULL,
  min REAL NOT NULL,
  polyline TEXT NOT NULL,            -- Google's encoded polyline, for drawing the road
  created_at TEXT NOT NULL
);

-- When the captain's app first showed an offer (docs/driver-app-plan.md, offer delivery). The time to answer
-- (driverOfferSeconds) starts then, not when the offer was made; an offer never shown in driverOfferReachSeconds
-- ends as 'unreached' and goes to the next captain. NULL for older offers.
ALTER TABLE ride_offers ADD COLUMN seen_at TEXT;

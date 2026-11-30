// Icons for saved place kinds (Home, Work, Other), shared by the place picker, the ride panel and the account page.
import { Briefcase, Home, MapPin } from "lucide-react";
import type { SavedPlaceKind } from "@quikfly/shared";

export const PLACE_ICON: Record<SavedPlaceKind, typeof Home> = { home: Home, work: Briefcase, other: MapPin };

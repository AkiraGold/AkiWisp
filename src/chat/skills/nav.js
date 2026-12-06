export const navSkill = {
  id: "nav",
  fence: "nav",
  triggers: [
    /\b(directions?|navigat(?:e|ion)|route|how (?:do|to) (?:i )?get|drive|walking|transit|from .+ to)\b/i,
  ],
  body:
    "Navigation: verify with search_places, short prose if useful, then ONE ```nav JSON — never hand-write map URLs. " +
    "```nav fields: title?, mode (driving|walking|transit), providers[], origin, stops[]. " +
    "stops = destinations in visit order only (do NOT repeat the start place inside stops). " +
    "origin: \"my_location\" when from the user; for A→B set origin to {\"name\",\"address\",\"lat\",\"lng\"} from search_places. " +
    "providers: only what the user asked for (google default ok). Allowed: google, apple, waze, here, mapy.",
};

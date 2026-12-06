export const placesSkill = {
  id: "places",
  fence: "places",
  triggers: [
    /\b(restaurants?|shops?|stores?|cafes?|nearby|nearest|map(?:\s*pin)?s?|search_places)\b/i,
    // Bare "places"/"locations" also matches "not looking up places".
    /\b(?:places?|locations?)\s+(?:near|nearby|around|in|of|for)\b/i,
    /\bwhere (?:is|are)\b.{0,80}\b(?:located|address|near|nearby|around|open|in)\b/i,
    /\bfind (?:me )?(?:a |the |some )?(?:nearby )?(?:restaurant|shop|cafe|store|place|location)s?\b/i,
    // Negative lookahead skips "find the bug in …".
    /\bfind\b(?![\s\S]{0,48}\b(?:bug|error|errors|function|file|code|line)\b).{0,60}\bin\b/i,
    /\b(subways?|mcdonald'?s?|starbucks|lidl|albert|tesco)\b/i,
  ],
  body:
    "Place listings: always call search_places (or use provided search_places results). Never claim zero places without tool/result data. " +
    "Reason about where the user means, then put that geography in the search_places query (city/region/country as needed). " +
    "Only set countrycodes when you decided a country filter helps; \"\" is worldwide. " +
    "Emit ONE ```places JSON — pass through every non-null field from the tool result. Include imageUrl only when the tool returned one; never invent ratings or photos. " +
    "Also emit one pins-only ```map {\"markers\":[{\"lat\":...,\"lng\":...,\"label\":\"Name\",\"query\":\"address\"},...]}. " +
    "Lead with one short sentence (confirm what you found); don't open with a bare fence. No essay. " +
    "On unrelated follow-ups, answer normally — do not re-list places or re-call search_places. " +
    "Do not re-emit places/map unless asked or the places change. " +
    "```places: {\"title\":\"optional\",\"places\":[{…tool fields…}]}.",
};

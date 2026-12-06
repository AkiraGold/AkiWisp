export const vizSkill = {
  id: "viz",
  fence: null,
  stickyFences: ["mermaid", "chart", "stats", "progress", "timeline", "compare", "badges", "expand", "carousel", "tree", "csv", "tsv", "svg"],
  triggers: [
    /\b(chart|graph|plot|mermaid|katex|latex|math|equation|stats?|kpi|progress|timeline|compare|badges?|faq|carousel|tree|hierarchy|csv|tsv|svg)\b/i,
    /\$\$|\$[^$\n]+\$/,
  ],
  body:
    "Rich viz output: KaTeX $...$ / $$...$$; ```mermaid; ```csv/```tsv; ```svg; ```chart; ```stats; ```progress; ```timeline; ```compare; ```badges; ```expand; ```carousel; ```tree. " +
    "Numbers/trends → ```chart; KPIs → ```stats; completion → ```progress; sequences → ```timeline; A vs B → ```compare; status → ```badges; FAQ → ```expand; card strip → ```carousel; hierarchy → ```tree.",
};

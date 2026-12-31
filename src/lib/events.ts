/** One career fair. Plain data only (no functions or patterns), so these can move into a database table later. */
export type FairEvent = {
  /** Short permanent name for the fair: lowercase letters, numbers and dashes. VITE_EVENT picks a fair by this. */
  id: string;
  /** Shown on attendee badges and the employer dashboard. */
  name: string;
  /**
   * The program filters on the employer dashboard, in order. A candidate goes in the first group with a keyword that
   * starts a word in their program: "analytic" matches "Data Analytics". Avoid very short keywords: "it" would also
   * match "Italian", so use "information tech".
   */
  programGroups: { label: string; keywords: string[] }[];
  /** Choices on the profile screen, also used to read resumes. Attendees can still type their own. At most 60 each. */
  skills: string[];
  certifications: string[];
  /** Our booth page on emergex.dev. Leave out for a fair that isn't at emergeX, and the button is hidden. */
  emergexUrl?: string;
};

/** Every fair badgeIn has been set up for. The first one is used when VITE_EVENT is blank. */
export const EVENTS: FairEvent[] = [
  {
    id: "career-fair-2026",
    name: "Career Fair 2026",
    programGroups: [
      { label: "Software Dev", keywords: ["software", "computer", "web"] },
      { label: "Data Analytics", keywords: ["data", "analytic"] },
      { label: "UX Design", keywords: ["ux", "design"] },
    ],
    skills: [
      "JavaScript", "Python", "Java", "C#", "SQL", "HTML/CSS", "React", "UX Design",
      "Data Analysis", "Cloud (AWS/Azure)", "Project Management", "Communication", "Teamwork",
    ],
    certifications: [
      "AWS Certified Cloud Practitioner", "Microsoft Azure Fundamentals (AZ-900)", "CompTIA Security+",
      "Google Cloud Digital Leader", "Oracle Certified Java Programmer", "Certified Scrum Master (CSM)",
      "Meta Front-End Developer", "Cisco CCNA",
    ],
    emergexUrl: "https://emergex.dev/projects/f26-finale-25308b9e-22f0-472a-9d44-f084aa5f2379",
  },
];

/** The fair with this id, or the first one if blank. Throws on an unknown id: a typo must not put the wrong fair on badges. */
export function findEvent(id: string | undefined, events: FairEvent[] = EVENTS): FairEvent {
  const wanted = id?.trim();
  const found = wanted ? events.find((e) => e.id === wanted) : events[0];
  if (!found) throw new Error(`VITE_EVENT is "${wanted}", but src/lib/events.ts only has: ${events.map((e) => e.id).join(", ")}`);
  return found;
}

/** Which of the fair's program groups a free-text program ("Software Development, SAIT") belongs to. */
export function groupFor(program: string, groups: FairEvent["programGroups"]): string {
  // Words separated by single spaces, with a space in front, so " data" only matches at the start of a word.
  const words = (s: string) => " " + s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
  const text = words(program);
  const group = groups.find((g) => g.keywords.some((k) => k.trim() && text.includes(words(k))));
  return group?.label ?? (program.split(",")[0].trim() || "Other");
}

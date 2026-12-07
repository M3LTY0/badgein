import type { Connection, RecruitmentStatus } from "../ConnectionsContext";

// Sample attendees for booth demos, so the employer view never starts empty.
// Made-up people. LinkedIn is left blank on purpose: a made-up profile URL could belong to a real person.
// Ids start with "demo-" so they can never clash with a real badge ID.
const PEOPLE: {
  id: string; name: string; program: string; skills: string[]; certs: string[];
  status: RecruitmentStatus; minutesAgo: number; notes?: string;
}[] = [
  {
    id: "demo-jordan-lee", name: "Jordan Lee", program: "Software Development Diploma, SAIT",
    skills: ["React", "JavaScript", "HTML/CSS", "Figma"], certs: ["AWS Certified Cloud Practitioner"],
    status: "Interested", minutesAgo: 2, notes: "Strong portfolio. Ask about the summer front-end role.",
  },
  {
    id: "demo-priya-shah", name: "Priya Shah", program: "UX Design Certificate, SAIT",
    skills: ["UX Design", "User Research", "Figma", "Prototyping"], certs: ["Google UX Design"],
    status: "New", minutesAgo: 6,
  },
  {
    id: "demo-marcus-bell", name: "Marcus Bell", program: "Information Technology Diploma, SAIT",
    skills: ["Linux", "Networking", "Troubleshooting", "Teamwork"], certs: ["Cisco CCNA", "CompTIA Network+"],
    status: "Follow up", minutesAgo: 11,
  },
  {
    id: "demo-ana-ruiz", name: "Ana Ruiz", program: "Data Analytics Post-Diploma, SAIT",
    skills: ["SQL", "Python", "Data Analysis", "Power BI"], certs: ["Microsoft PL-300"],
    status: "Interested", minutesAgo: 17,
  },
  {
    id: "demo-ethan-park", name: "Ethan Park", program: "Software Development Diploma, SAIT",
    skills: ["Java", "C#", "SQL", "Teamwork"], certs: ["Oracle Certified Java Programmer"],
    status: "New", minutesAgo: 24,
  },
  {
    id: "demo-mei-chen", name: "Mei Chen", program: "Data Analytics Post-Diploma, SAIT",
    skills: ["Python", "Data Analysis", "Cloud (AWS/Azure)", "Communication"], certs: ["Google Cloud Digital Leader"],
    status: "New", minutesAgo: 31,
  },
  {
    id: "demo-liam-oconnor", name: "Liam O'Connor", program: "Software Development Diploma, SAIT",
    skills: ["JavaScript", "React", "Cloud (AWS/Azure)"], certs: ["Meta Front-End Developer", "Microsoft Azure Fundamentals (AZ-900)"],
    status: "Not interested", minutesAgo: 42,
  },
  {
    id: "demo-sofia-martins", name: "Sofia Martins", program: "UX Design Certificate, SAIT",
    skills: ["UX Design", "HTML/CSS", "Communication", "Project Management"], certs: ["Certified Scrum Master (CSM)"],
    status: "Follow up", minutesAgo: 55,
  },
];

/** The sample connections, timed relative to now so they read as "scanned earlier today". */
export function demoConnections(now = Date.now()): Connection[] {
  return PEOPLE.map(({ minutesAgo, ...p }) => ({
    ...p,
    resume: `${p.name.replace(/[^A-Za-z]+/g, "_")}_Resume.pdf`,
    linkedin: "",
    savedAt: now - minutesAgo * 60_000,
  }));
}

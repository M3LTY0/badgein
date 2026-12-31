import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAccount } from "../AccountContext";
import { useProfile } from "../ProfileContext";
import { deleteMyData } from "../lib/deleteMyData";

// DRAFT for the team to review. It describes what the code does today, and it is not legal advice.
// Update it in the same pull request as any change to what is collected, where it goes or how long it is kept.

/** Who answers privacy questions: a name or job title, and an email. Alberta's PIPA expects one. Fill in before launch. */
const CONTACT = { who: "", email: "" };
/** Country the Supabase project is hosted in (Supabase > Project Settings > General > Region). Fill in before launch. */
const DATABASE_COUNTRY = "the United States (Oregon)";
const UPDATED = "December 30, 2026";

/** What badgeIn keeps, where, and who sees it. Opens for anyone, signed in or not. */
export default function Privacy() {
  const navigate = useNavigate();
  // "default" means this page was opened directly (or in a new tab), so there is nothing to go back to.
  const openedDirectly = useLocation().key === "default";
  return (
    <article className="flex flex-1 flex-col">
      <Link
        to="/"
        onClick={(e) => {
          if (openedDirectly) return;
          e.preventDefault();
          navigate(-1);
        }}
        className="self-start text-[0.5938rem] text-slate-300 hover:text-white"
      >
        ‹ Back
      </Link>
      <h1 className="mt-2.5 text-[0.875rem] font-extrabold">Your privacy on badgeIn</h1>
      <p className="mt-1 text-[0.5312rem] text-slate-400">Updated {UPDATED}</p>
      <p role="note" className="mt-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[0.5625rem] leading-snug text-amber-100">
        This is a draft. The badgeIn team is still reviewing it.
      </p>

      <Section title="The short version">
        <p>
          badgeIn shares your badge with people you meet at a career fair. Your profile is kept in your browser, and in our
          database too if you sign in with LinkedIn. A copy of your badge goes through our database when you connect with someone. We don't sell your information or show ads.
        </p>
      </Section>

      <Section title="What's on your badge">
        <p>
          Your name, program and skills are always on it. Your certifications, LinkedIn link and resume file name are on it
          unless you turn them off on your profile. A recruiter's badge has their name, company, job title, LinkedIn link
          and what they're hiring for.
        </p>
        <p>
          Anyone who scans your badge or has its link can see what's on it, not only recruiters. They can save it, export
          it or pass it on. Changing your profile doesn't change badges you've already shared.
        </p>
      </Section>

      <Section title="What's kept in your browser">
        <p>
          Your full profile, the people you've saved, and any notes and statuses a recruiter adds. Anyone using the same
          browser can see them. If you signed up with just a name, this is the only place they're kept.
        </p>
      </Section>

      <Section title="What we keep in our database">
        <List
          items={[
            "When you scan or open someone's badge while you have an account, a copy of your badge is saved for them to collect. The same happens the other way when they scan yours.",
            "If you save someone before you have an account, your badge is sent to them after you sign up.",
            "If our team writes your badge to a sticker, a copy is saved so the sticker can open it.",
            "If you save your resume PDF, we keep it in private storage along with your choices about who can open it.",
            "If you save your account with LinkedIn, we keep your full profile, the people you've saved, and your notes and statuses, so they're there on your next device. Other people using badgeIn can't see your notes or statuses.",
            "If you continue with LinkedIn, our sign-in system keeps your name, email address and profile photo link from LinkedIn.",
          ]}
        />
      </Section>

      <Section title="Your resume">
        <p>
          When you choose a PDF, it's read in your browser. Its text, which can include contact details, is sent to an AI
          service run by Anthropic to fill in your profile. We don't save that text. To avoid this, skip the upload and type
          your details in.
        </p>
        <p>
          The PDF is uploaded only if you tap Save my PDF. You then choose who can open it: only recruiters you pick, which is
          how it starts, or any recruiter you connect with. People who scan your badge see just its file name. You can stop sharing or delete the PDF at
          any time, but a recruiter may already have downloaded it. We don't check that someone who says they're a recruiter is
          one, so picking them yourself is the safer choice.
        </p>
      </Section>

      <Section title="Companies that help us run badgeIn">
        <List
          items={[
            `Supabase runs our database and sign-in${DATABASE_COUNTRY ? `, hosted in ${DATABASE_COUNTRY}` : ""}.`,
            "Vercel hosts the site and handles requests to it, including your IP address.",
            "Anthropic reads resume text. It says it deletes API data within 30 days, except where it must keep it longer by law or to enforce its usage policy.",
            "LinkedIn handles sign-in, if you choose it.",
            "Google Fonts provides the lettering, so your browser contacts Google when the site loads.",
          ]}
        />
        <p>These companies may handle your information outside Canada, including in the United States.</p>
      </Section>

      <Section title="How long we keep it, and deleting it">
        <p>
          Signing out deletes what's in your browser. It doesn't delete your LinkedIn-saved account, the other copies in our
          database or the ones other people have saved. Database copies don't expire on their own yet.
        </p>
        <p>
          Delete my data removes your badge copies, stickers, saved resume, profile, connections and LinkedIn sign-in from our
          database, and clears this browser. It doesn't remove your badge from the connections other people have saved, or from
          files they've downloaded.
        </p>
        <DeleteMyData />
      </Section>

      <Section title="Questions and requests">
        <p>
          You can ask what we hold about you, and ask us to correct or delete it.{" "}
          {CONTACT.email ? (
            <>
              Contact {CONTACT.who || "the badgeIn team"} at{" "}
              <a href={`mailto:${CONTACT.email}`} className="break-all font-bold text-brand">{CONTACT.email}</a>.
            </>
          ) : (
            "We'll add a contact address here before this draft is final."
          )}
        </p>
      </Section>
    </article>
  );
}

function DeleteMyData() {
  const { account, signOut } = useAccount();
  const { profile } = useProfile();
  const [step, setStep] = useState<"idle" | "confirm" | "working" | "failed">("idle");
  if (!account) return <p>To delete your data, open this page in the browser where you use badgeIn.</p>;
  const run = () => {
    setStep("working");
    // Signing out clears this browser, so it waits until the database copies are gone.
    deleteMyData(account, profile).then(signOut, () => setStep("failed"));
  };
  if (step === "idle") {
    return (
      <button type="button" onClick={() => setStep("confirm")} className="w-full rounded-lg border border-red-500/40 py-2 text-[0.625rem] font-bold text-red-400 transition hover:bg-red-500/10">
        Delete my data
      </button>
    );
  }
  return (
    <div className="rounded-lg border border-red-500/40 p-2">
      <p className="font-bold text-white">Delete everything? This can't be undone.</p>
      <p className="mt-0.5">Stickers for your badge stop working. A QR code or link you already shared still shows what was on it{account.role === "employer" ? ", and your candidates and notes are deleted" : ""}.</p>
      {step === "failed" && <p role="alert" className="mt-1 text-red-400">Some of your data couldn't be deleted, so nothing was cleared from this browser. Check your connection, then try again.</p>}
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" disabled={step === "working"} onClick={run} className="flex-1 rounded-lg bg-red-600 py-1.5 font-bold text-white disabled:opacity-60">
          {step === "working" ? "Deleting…" : "Delete"}
        </button>
        <button type="button" disabled={step === "working"} onClick={() => setStep("idle")} className="flex-1 rounded-lg border border-line py-1.5 font-bold text-white">Keep</button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-3">
      <h2 className="text-[0.6562rem] font-bold text-white">{title}</h2>
      <div className="mt-1 space-y-1.5 text-[0.5938rem] leading-snug text-slate-300">{children}</div>
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-3">
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

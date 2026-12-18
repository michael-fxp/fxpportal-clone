import { Card, PropertyList, PropertyRow } from "@fxp/design-system";
import type { CvActor } from "@/lib/cv";
import type { CvAnswers } from "@/lib/cv-answers";

const Rows = ({ label, items }: { label: string; items: { label: string; value: string }[] }) => <PropertyList aria-label={label}>{items.map(item => <PropertyRow key={item.label} label={item.label}>{item.value}</PropertyRow>)}</PropertyList>;

const shown = (value: string | null | undefined) => (value && value.trim() ? value : "Not given");
const birthDay = (value: string) => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}/${match[2]}/${match[1]}` : value; };

/**
 * The admin's read-only view of the submitted CV answers (issue #164), in the generator's sections, with the player's latest change request on top. It shows the submitted copy,
 * never the live draft. With no portal answers (a GHL form submission) it says so, and the review link and PDF upload stay as before.
 */
export function CvAnswersPanel({ answers, latestNote, revisionBy, generated }: { answers: CvAnswers | null | undefined; latestNote?: string | null; revisionBy?: CvActor; generated: boolean }) {
  if (!answers) return generated ? <Card><h2 className="section-title">Answers</h2><p className="cv-card__text">Answers came from the GHL form. Use the CV review link, then upload the PDF.</p></Card> : null;
  return (
    <Card className="cv-answers">
      <h2 className="section-title">Answers</h2>
      {latestNote && <><p className="cv-card__text">{revisionBy === "admin" ? "Your latest request to the player:" : "The player's latest change request:"}</p><p className="cv-card__note">{latestNote}</p></>}
      <h3 className="cv-answers__title">Player identity</h3>
      <Rows label="Player identity" items={[{ label: "Full name", value: shown(answers.name) }, { label: "Position", value: shown(answers.position) }, { label: "Photo", value: answers.photoFileId ? "Uploaded" : "Not given" }]} />
      <h3 className="cv-answers__title">Personal details</h3>
      <Rows label="Personal details" items={[
        { label: "Date of birth", value: shown(birthDay(answers.personal.dob)) }, { label: "Place of birth", value: shown(answers.personal.pob) }, { label: "Passports", value: shown(answers.personal.passport) },
        { label: "Current club", value: answers.personal.currentClub || "Free Agent" }, { label: "Height", value: shown(answers.personal.height) }, { label: "Weight", value: shown(answers.personal.weight) },
        { label: "Preferred foot", value: shown(answers.personal.foot) }, { label: "Phone", value: shown(answers.contact.phone) }, { label: "Email", value: shown(answers.contact.email) },
      ]} />
      {answers.stats && (answers.stats.season || answers.stats.appearances || answers.stats.goals || answers.stats.assists) && <>
        <h3 className="cv-answers__title">Stats</h3>
        <Rows label="Stats" items={[
          { label: "Season", value: shown(answers.stats.season) }, { label: "Appearances", value: shown(answers.stats.appearances) },
          { label: "Goals", value: shown(answers.stats.goals) }, { label: "Assists", value: shown(answers.stats.assists) },
        ]} />
      </>}
      <h3 className="cv-answers__title">Club history</h3>
      {answers.clubs.length ? <ol className="cv-answers__list">{answers.clubs.map((club, index) => <li key={index}>{club.name}, {club.country}, {club.years}</li>)}</ol> : <p className="muted">Not given</p>}
      <h3 className="cv-answers__title">Languages</h3>
      {answers.languages.length ? <ul className="cv-answers__list">{answers.languages.map((language, index) => <li key={index}>{language.name}{language.level ? `, ${language.level}` : ""}</li>)}</ul> : <p className="muted">Not given</p>}
      <h3 className="cv-answers__title">Achievements</h3>
      {answers.achievements.length ? <>{answers.achievementTitle && <p className="cv-card__text">{answers.achievementTitle}</p>}<ul className="cv-answers__list">{answers.achievements.map((item, index) => <li key={index}>{item}</li>)}</ul></> : <p className="muted">Not given</p>}
      <h3 className="cv-answers__title">References</h3>
      {answers.references.length ? <ul className="cv-answers__list">{answers.references.map((reference, index) => <li key={index}>{[reference.name, reference.role, reference.phone, reference.email].filter(Boolean).join(", ")}</li>)}</ul> : <p className="muted">Not given</p>}
      <h3 className="cv-answers__title">About me</h3>
      <p className="cv-card__text cv-answers__about">{shown(answers.aboutMe)}</p>
    </Card>
  );
}

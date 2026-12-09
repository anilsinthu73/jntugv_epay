// The programme catalog is shared with the server: backend/src/config/programmes.json is bundled at build time,
// so the forms offer exactly what the server accepts. Change programmes there, never here.
import CATALOG from "../../../backend/src/config/programmes.json";

export const ROMAN = ["I", "II", "III", "IV", "V", "VI"];
export const PROGRAMMES = CATALOG.programmes;
export const EXAM_TYPES = CATALOG.examTypes;
export const DEGREE_DOCUMENTS = CATALOG.degreeDocuments;
export const CERTIFICATE_COURSES = Object.entries(CATALOG.certificateCourses).map(([code, c]) => ({ code, ...c }));

const entries = filter => Object.entries(PROGRAMMES).filter(([code, p]) => filter(code, p));
const asOptions = list => list.map(([code, p]) => ({ value: code, label: `${p.name} — ${p.full}` }));

// Programmes whose examinations are paid on the engineering or the pharmacy exam page.
export const examProgrammeOptions = pharmacy =>
  asOptions(entries((_, p) => p.examYears > 0 && (p.group === "pharmacy") === pharmacy));

export const admissionProgrammeOptions = pharmacy =>
  asOptions(entries((code, p) => code !== "PHD" && (p.group === "pharmacy") === pharmacy));

export const allProgrammeOptions = () => asOptions(entries(() => true));

export const yearOptions = count => ROMAN.slice(0, count).map(r => ({ value: r, label: `${r} Year` }));

export const documentAppliesTo = (doc, programme) =>
  DEGREE_DOCUMENTS[doc] && (DEGREE_DOCUMENTS[doc].programmes === "ALL" || DEGREE_DOCUMENTS[doc].programmes.includes(programme));

// Recognise the programme from a hall ticket parse (htParser's course labels).
export function programmeFromParsed(label = "") {
  const s = label.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.startsWith("BTECH")) return "BTECH";
  if (s.startsWith("MTECH")) return "MTECH";
  if (s === "MCA") return "MCA";
  if (s === "MBA" || s.includes("MANAGEMENT")) return "MBA";
  if (s.startsWith("BPHARM")) return "BPHARM";
  if (s.startsWith("MPHARM")) return "MPHARM";
  if (s.startsWith("PHARMD")) return "PHARMD";
  return "";
}

// Academic batches offered for certificate courses: last, current and next (academic year starts in June).
export function batchOptions(today = new Date()) {
  const start = today.getMonth() >= 5 ? today.getFullYear() : today.getFullYear() - 1;
  return [start - 1, start, start + 1].map(y => {
    const value = `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    return { value, label: `${value} batch` };
  });
}

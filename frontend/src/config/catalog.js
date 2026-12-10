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

export const admissionProgrammeOptions = pharmacy =>
  asOptions(entries((code, p) => code !== "PHD" && (p.group === "pharmacy") === pharmacy));

// Academic batches offered for certificate courses: last, current and next (academic year starts in June).
export function batchOptions(today = new Date()) {
  const start = today.getMonth() >= 5 ? today.getFullYear() : today.getFullYear() - 1;
  return [start - 1, start, start + 1].map(y => {
    const value = `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    return { value, label: `${value} batch` };
  });
}

// Hall-ticket branch codes used only for the "auto-detected" preview; unknown codes show nothing and are never saved.
// Standard JNTU codes (01 Civil, 02 EEE, 03 Mechanical, 04 ECE, 05 CSE, 12 IT). Confirm additions with the Examination branch.
export const BRANCH_MAP = {
  "01": "Civil Engineering",
  "02": "Electrical and Electronics Engineering",
  "03": "Mechanical Engineering",
  "04": "Electronics and Communication Engineering",
  "05": "Computer Science and Engineering",
  "12": "Information Technology",
  "MET": "Metallurgical Engineering",
  "MG": "Management (MBA)",
  "0MG": "Management (MBA)",
};

export const SPECIALIZATION_MAP = {
  "AI": "Artificial Intelligence",
  "DS": "Data Science",
  "CS": "Cyber Security",
  "SE": "Software Engineering",
  "VLSI": "VLSI Design",
  "CE": "Communication Engineering",
  "R": "Robotics",
  "EM": "Embedded Systems",

};

export function detectSpecialization(branchCode) {
  // Simple logic based on branch codes
  if (branchCode.endsWith("AI")) return "AI";
  if (branchCode.endsWith("DS")) return "DS";
  if (branchCode.endsWith("CS")) return "CS";
  if (branchCode.endsWith("SE")) return "SE";
  if (branchCode.endsWith("VLSI")) return "VLSI";
  if (branchCode.endsWith("CE")) return "CE";
  if (branchCode.endsWith("R")) return "R";
  if (branchCode.endsWith("EM")) return "EM";
  return null;
}

/** Parse standard HT number format: YYCCBBTTRRRR
 * /
 * export function parseHTNo(s) {
 * // Standardize
 *  
 * s = s.replace(/\s+/g, "").toUpperCase();
 *   // Example: 21CS01AC05
 *   const regex = /^([0-9]{2})([A-Z0-9]{2,4})([0-9]{2})([A-Z])([0-9]{4})$/;
 *   const match = s.match(regex);
 *  if (!match) {
 *       return { valid: false, raw: s };
 *   }
 *   const [_, year, collegeCode, branchCode, typeCode, roll] = match;
 *  return {
 *     valid: true,
 *    raw: s,
 *    year: parseInt(year, 10) + 2000,
 *  
 *  
 *   collegeCode,
 *   branchCode,
 *   typeCode,
 *   roll: parseInt(roll, 10),
 *  };
 * }
 * /
 * / Example usage:
 * const parsed = parseHTNo("21CS01AC05");
 * if (parsed.valid) {
 *   console.log("Year:", parsed.year);
 *   console.log("College Code:", parsed.collegeCode);
 *   console.log("Branch Code:", parsed.branchCode);
 *  console.log("Type Code:", parsed.typeCode);
 *  console.log("Roll Number:", parsed.roll);
 * } else {
 *  console.log("Invalid HT number format");
 * }
 *  /
 * / Add more branches here...
 * / };
 * / export const SPECIALIZATION_MAP = {
 *  "AI": "Artificial Intelligence",
 *  "DS": "Data Science", 
 * "CS": "Cyber Security",
 * "SE": "Software Engineering",
 * "VLSI": "VLSI Design",
 * "CE": "Communication Engineering",
 *  "R": "Robotics",
 * "EM": "Embedded Systems",
 * // Add more specializations here...
 * };
 * / export function detectSpecialization(branchCode) {
 *  // Simple logic based on branch codes
 *  if (branchCode.endsWith("AI")) return "AI";
 * if (branchCode.endsWith("DS")) return "DS";
 * if (branchCode.endsWith("CS")) return "CS";
 * if (branchCode.endsWith("SE")) return "SE";
 * if (branchCode.endsWith("VLSI")) return "VLSI";
 * if (branchCode.endsWith("CE")) return "CE";
 * if (branchCode.endsWith("R")) return "R";
 * if (branchCode.endsWith("EM")) return "EM";
 * return null;
 * }
 * */
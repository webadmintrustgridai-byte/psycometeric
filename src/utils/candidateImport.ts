import { Candidate } from '../types';

export const TEMPLATE_ROWS = [
  ['Name', 'Email', 'Mobile Number', 'Date of Birth', 'College', 'Department', 'Degree', 'Academic Year', 'College ID Number'],
  ['Asha Sample', 'asha.sample@example.com', '9000000001', '15/08/2004', 'Sample College', 'Computer Science', 'B.Tech', '4th Year', 'SC-001'],
  ['Ravi Sample', 'ravi.sample@example.com', '9000000002', '02/01/2005', 'Sample College', 'Electronics', 'B.Tech', '4th Year', 'SC-002']
];

type Field = 'Candidate_ID' | 'Full_Name' | 'Primary_Email' | 'Mobile_Number' | 'Date_of_Birth' | 'College_Name' | 'Department' | 'Degree' | 'Academic_Year' | 'College_ID_Number';
const HEADERS: Record<Field, string[]> = {
  Candidate_ID: ['candidateid'],
  Full_Name: ['name', 'fullname', 'candidatename', 'studentname'],
  Primary_Email: ['email', 'mail', 'mailid', 'emailid', 'emailaddress', 'primaryemail'],
  Mobile_Number: ['mobile', 'mobilenumber', 'mobileno', 'phone', 'phonenumber', 'contactnumber'],
  Date_of_Birth: ['dob', 'dateofbirth', 'birthdate'],
  College_Name: ['college', 'collegename', 'institution', 'university'],
  Department: ['department', 'branch', 'dept'],
  Degree: ['degree', 'course'],
  Academic_Year: ['academicyear', 'year'],
  College_ID_Number: ['collegeidnumber', 'collegeid', 'rollnumber', 'rollno', 'registernumber']
};
const REQUIRED: [Field, string][] = [['Full_Name', 'Name'], ['Primary_Email', 'Email'], ['Mobile_Number', 'Mobile Number'], ['Date_of_Birth', 'Date of Birth']];

export interface ImportRow {
  /** The row number in the file, as the spreadsheet shows it. */
  line: number;
  person: Partial<Candidate>;
  status: 'NEW' | 'EXISTING' | 'PROBLEM';
  notes: string[];
  candidateId?: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Reads 15/08/2004, 15-08-2004, 2004-08-15 and the day numbers of Excel. Gives 2004-08-15, or '' when it is no date. */
export function readDate(value: string): string {
  const text = value.trim();
  let parts: number[] | null = null;
  const dayFirst = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/.exec(text);
  const yearFirst = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T ].*)?$/.exec(text);
  if (dayFirst) parts = [Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1])];
  else if (yearFirst) parts = yearFirst.slice(1, 4).map(Number);
  else if (/^\d{5}(\.\d+)?$/.test(text)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 864e5);
    parts = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
  }
  if (!parts) return '';
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  const isReal = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isReal ? `${year}-${pad(month)}-${pad(day)}` : '';
}

const lastTen = (mobile: unknown) => String(mobile ?? '').replace(/\D/g, '').slice(-10);

/** Sorts the rows of a file into new people, people who are already registered, and rows with a problem. */
export function reviewImport(rows: string[][], known: Candidate[], today = new Date()): ImportRow[] {
  if (rows.length < 2) throw new Error('The file needs a row of headings and at least one candidate.');
  const headings = rows[0].map(cell => cell.toLowerCase().replace(/[^a-z]/g, ''));
  const column = Object.fromEntries(Object.entries(HEADERS).map(([field, names]) => [field, headings.findIndex(h => names.includes(h))])) as Record<Field, number>;
  const missing = REQUIRED.filter(([field]) => column[field] === -1).map(([, name]) => name);
  if (missing.length > 0) throw new Error(`These columns are missing: ${missing.join(', ')}. Use the headings of the template.`);

  const emailOf = (c: Candidate) => String(c.Primary_Email || c.Email || '').trim().toLowerCase();
  const byEmail = new Map(known.map(c => [emailOf(c), c]));
  const byMobile = new Map(known.filter(c => lastTen(c.Mobile_Number).length === 10).map(c => [lastTen(c.Mobile_Number), c]));
  const lineOfEmail = new Map<string, number>();
  const lineOfMobile = new Map<string, number>();

  return rows.slice(1).map((cells, i) => {
    const line = i + 2;
    const person = Object.fromEntries((Object.keys(HEADERS) as Field[])
      .map(field => [field, (cells[column[field]] || '').replace(/\s+/g, ' ').trim()])
      .filter(([, value]) => value)) as Partial<Candidate>;
    const notes: string[] = [];
    let isProblem = false;
    const problem = (text: string) => { notes.push(text); isProblem = true; };

    const email = (person.Primary_Email || '').toLowerCase();
    person.Primary_Email = email;
    if (!person.Full_Name) problem('The name is missing.');
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) problem('The email address is missing or not valid.');
    else if (lineOfEmail.has(email)) problem(`The same email address is in row ${lineOfEmail.get(email)}.`);
    else lineOfEmail.set(email, line);

    const existing = byEmail.get(email);
    const rawMobile = person.Mobile_Number || '';
    const mobile = lastTen(rawMobile);
    if (/e\+/i.test(rawMobile)) problem('Excel shortened the mobile number. Format that column as text and save again.');
    else if (mobile.length < 10) { if (!existing) problem('The mobile number needs 10 digits.'); }
    else {
      const owner = byMobile.get(mobile);
      if (owner && emailOf(owner) !== email) notes.push(`${owner.Full_Name} has the same mobile number.`);
      if (lineOfMobile.has(mobile)) notes.push(`Row ${lineOfMobile.get(mobile)} has the same mobile number.`);
      else lineOfMobile.set(mobile, line);
    }
    const birthday = readDate(person.Date_of_Birth || '');
    const age = birthday ? (today.getTime() - new Date(birthday).getTime()) / (365.25 * 864e5) : NaN;
    if (!(age >= 14 && age <= 80)) { if (!existing) problem('The date of birth is missing or not valid. Write it as 15/08/2004.'); }
    person.Date_of_Birth = age >= 14 && age <= 80 ? birthday : '';

    if (person.Candidate_ID && existing && existing.Candidate_ID !== person.Candidate_ID) {
      problem(`This email address belongs to ${existing.Candidate_ID}, not ${person.Candidate_ID}.`);
    } else if (person.Candidate_ID && !existing && known.some(c => c.Candidate_ID === person.Candidate_ID)) {
      problem(`${person.Candidate_ID} already belongs to someone with another email address.`);
    } else if (person.Candidate_ID && !/^[\w-]{3,40}$/.test(person.Candidate_ID)) problem('The candidate ID is not valid.');
    if (existing && !isProblem) notes.unshift('Already registered. The ID and account stay the same.');
    return { line, person, status: isProblem ? 'PROBLEM' : existing ? 'EXISTING' : 'NEW', notes, candidateId: existing?.Candidate_ID };
  });
}

/** atogo stored tender deadlines as free text ('Ouvert' by default). */
const MONTHS: Record<string, number> = {
  janvier: 0,
  février: 1,
  fevrier: 1,
  mars: 2,
  avril: 3,
  mai: 4,
  juin: 5,
  juillet: 6,
  août: 7,
  aout: 7,
  septembre: 8,
  octobre: 9,
  novembre: 10,
  décembre: 11,
  decembre: 11,
};

/** End of that day (UTC), or null when the date does not exist (32/13 would otherwise roll over). */
function endOfDay(year: number, month: number, day: number): Date | null {
  const d = new Date(Date.UTC(year, month, day, 23, 59, 59));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month && d.getUTCDate() === day ? d : null;
}

/** 'Ouvert' → null; ISO, dd/mm/yyyy or "15 décembre 2026" → end of that day; else null + warning. */
export function parseDeadline(raw: string, warn: (m: string) => void): Date | null {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'ouvert') return null;
  let d: Date | null = null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const text = /^(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})$/.exec(s);
  if (iso) d = endOfDay(+iso[1]!, +iso[2]! - 1, +iso[3]!);
  else if (dmy) d = endOfDay(+dmy[3]!, +dmy[2]! - 1, +dmy[1]!);
  else if (text && MONTHS[text[2]!] !== undefined) d = endOfDay(+text[3]!, MONTHS[text[2]!]!, +text[1]!);
  if (!d) warn(`unparseable deadline "${raw}" → null (open-ended)`);
  return d;
}

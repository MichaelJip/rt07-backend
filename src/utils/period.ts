// Helper format periode iuran "YYYY-MM" (dipakai cron, register, import, dll).

export function toPeriod(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function getCurrentPeriod(now: Date = new Date()): string {
  return toPeriod(now.getFullYear(), now.getMonth() + 1);
}

// Daftar periode dari (startYear, startMonth) sampai (endYear, endMonth), inklusif.
export function generatePeriods(
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number
): string[] {
  const periods: string[] = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    periods.push(toPeriod(year, month));
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }
  return periods;
}

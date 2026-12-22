/** Why a pair of thread dates cannot be saved, or null. Dates are YYYY-MM-DD. */
export function threadDatesError(
  injuryDate: string | null | undefined,
  surgeryDate: string | null | undefined,
): string | null {
  if (injuryDate && surgeryDate && surgeryDate < injuryDate) {
    return 'The surgery date is before the injury date. Correct one of them.';
  }
  return null;
}

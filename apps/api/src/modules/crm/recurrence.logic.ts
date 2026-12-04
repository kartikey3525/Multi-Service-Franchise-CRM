export type RecurrenceCadence = Readonly<{
  unit: 'days' | 'weeks' | 'months' | 'years';
  interval: number;
}>;

export type RecurrenceEligibility = Readonly<{
  recurring?: boolean;
  approved?: boolean;
  cadence?: RecurrenceCadence | null;
}>;
export function recurrenceNoopCode(
  settings: RecurrenceEligibility | null | undefined,
): string | null {
  if (!settings) return 'RECURRENCE_SETTINGS_MISSING';
  if (!settings.approved) return 'RECURRENCE_SETTINGS_UNAPPROVED';
  if (!settings.recurring) return 'RECURRENCE_NOT_ENABLED_FOR_SERVICE';
  if (!settings.cadence) return 'RECURRENCE_CADENCE_MISSING';
  return null;
}

export function recurrenceRetryState(attempts: number): 'pending' | 'dead' {
  return Number.isSafeInteger(attempts) && attempts >= 8 ? 'dead' : 'pending';
}

const IST_MINUTES = 330;

/** Computes a local IST calendar date, clamping month/year anniversaries to month end. */
export function nextRecurrenceDueOn(
  anchor: Date,
  cadence: RecurrenceCadence,
  leadTimeDays: number,
): Date {
  if (
    !Number.isFinite(anchor.getTime()) ||
    !Number.isSafeInteger(cadence.interval) ||
    cadence.interval < 1 ||
    !Number.isSafeInteger(leadTimeDays) ||
    leadTimeDays < 0
  )
    throw new RangeError('INVALID_RECURRENCE');
  const local = new Date(anchor.getTime() + IST_MINUTES * 60_000);
  let year = local.getUTCFullYear();
  let month = local.getUTCMonth();
  let day = local.getUTCDate();
  if (cadence.unit === 'days' || cadence.unit === 'weeks') {
    const next = new Date(
      Date.UTC(year, month, day + cadence.interval * (cadence.unit === 'weeks' ? 7 : 1)),
    );
    year = next.getUTCFullYear();
    month = next.getUTCMonth();
    day = next.getUTCDate();
  } else {
    const months = cadence.interval * (cadence.unit === 'years' ? 12 : 1);
    const first = new Date(Date.UTC(year, month + months, 1));
    year = first.getUTCFullYear();
    month = first.getUTCMonth();
    day = Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  }
  const dueLocal = new Date(Date.UTC(year, month, day - leadTimeDays));
  return new Date(
    Date.UTC(dueLocal.getUTCFullYear(), dueLocal.getUTCMonth(), dueLocal.getUTCDate()) -
      IST_MINUTES * 60_000,
  );
}

export function recurrencePreview(
  anchor: Date,
  cadence: RecurrenceCadence,
  leadTimeDays: number,
  count = 3,
): Date[] {
  const dates: Date[] = [];
  let current = anchor;
  for (let index = 0; index < count; index += 1) {
    dates.push(nextRecurrenceDueOn(current, cadence, leadTimeDays));
    current = nextRecurrenceDueOn(current, cadence, 0);
  }
  return dates;
}

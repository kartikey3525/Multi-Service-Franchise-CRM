export type LowBalanceAlert = Readonly<{
  thresholdPaise: number;
  availablePaise: number;
}>;

/** A derived, read-time alert. Repeated statement reads return the same alert without creating noise. */
export function lowBalanceAlertFor(
  availablePaise: number,
  thresholdPaise: number | null | undefined,
): LowBalanceAlert | null {
  if (thresholdPaise == null || availablePaise > thresholdPaise) return null;
  return { thresholdPaise, availablePaise };
}

export type PayoutCsvRow = Readonly<{
  requestId: string;
  partnerCode: string;
  bankAccount: string;
  ifsc: string;
  netPaise: number;
}>;

export function calculatePayoutItem(
  amountPaise: number,
  tdsThresholdPaise: number,
  tdsPercentBps: number,
) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0)
    throw new Error('INVALID_PAYOUT_AMOUNT');
  if (
    !Number.isSafeInteger(tdsThresholdPaise) ||
    tdsThresholdPaise < 0 ||
    !Number.isSafeInteger(tdsPercentBps) ||
    tdsPercentBps < 0 ||
    tdsPercentBps > 10_000
  )
    throw new Error('INVALID_TDS_SETTINGS');
  const tdsPaise =
    amountPaise >= tdsThresholdPaise
      ? Number((BigInt(amountPaise) * BigInt(tdsPercentBps)) / 10_000n)
      : 0;
  const netPaise = amountPaise - tdsPaise;
  if (!Number.isSafeInteger(tdsPaise) || tdsPaise >= amountPaise || netPaise <= 0)
    throw new Error('INVALID_PAYOUT_AMOUNT');
  return { tdsPaise, netPaise } as const;
}

export function buildPayoutCsv(rows: readonly PayoutCsvRow[]) {
  const field = (value: string) => {
    const normalized = value.trim();
    if (
      !normalized ||
      [...normalized].some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      })
    )
      throw new Error('UNSAFE_BANK_EXPORT_VALUE');
    const safe = /^[=+\-@\t]/u.test(normalized) ? `'${normalized}` : normalized;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const lines = ['request_id,partner_code,bank_account,ifsc,net_paise'];
  for (const row of rows) {
    if (!Number.isSafeInteger(row.netPaise) || row.netPaise <= 0)
      throw new Error('UNSAFE_BANK_EXPORT_VALUE');
    lines.push(
      [
        field(row.requestId),
        field(row.partnerCode),
        field(row.bankAccount),
        field(row.ifsc),
        row.netPaise,
      ].join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

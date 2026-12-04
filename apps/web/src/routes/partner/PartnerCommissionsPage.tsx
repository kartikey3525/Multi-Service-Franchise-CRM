import { useEffect, useState, type FormEvent } from 'react';
import { ApiRequestError, apiRequest } from '../../lib/api';
import { Button, Card, EmptyState, FormField, Input, Skeleton, Toast } from '../../components/ui';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type CommissionRow = {
  orderNumber: string;
  orderStatus: string;
  level: number;
  amountPaise: number;
  entryStatus: string;
  ledgerType: 'commission' | 'commission_reversal';
  postedAt: string;
};
type CommissionMonth = {
  month: string;
  creditTotalPaise: number;
  reversalTotalPaise: number;
  netPaise: number;
  rows: CommissionRow[];
  canViewDownline: boolean;
};
type DownlineItem = {
  partnerCode: string;
  tier: string;
  orderNumber: string;
  orderStatus: string;
  amountPaise: number;
  status: string;
  ruleScope: string;
  hasScopedOverride: boolean;
  createdAt: string;
};

const copy = { en: en.partnerCommissions, hi: hi.partnerCommissions };
function currentMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
}

function currentFinancialYear() {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(values.find((part) => part.type === 'year')?.value);
  const month = Number(values.find((part) => part.type === 'month')?.value);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function PartnerCommissionsPage() {
  const [hindi, setHindi] = useState(false);
  const text = copy[hindi ? 'hi' : 'en'];
  const [month, setMonth] = useState(currentMonth());
  const [financialYear, setFinancialYear] = useState(currentFinancialYear());
  const [data, setData] = useState<CommissionMonth | null>(null);
  const [downline, setDownline] = useState<DownlineItem[]>([]);
  const [canViewDownline, setCanViewDownline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState('');

  async function load(selectedMonth = month) {
    setLoading(true);
    setClosed(false);
    setError(false);
    try {
      const result = await apiRequest<CommissionMonth>(
        `/commissions?month=${encodeURIComponent(selectedMonth)}`,
      );
      setData(result);
      setCanViewDownline(result.canViewDownline);
      if (result.canViewDownline) {
        const detail = await apiRequest<{ items: DownlineItem[] }>(
          `/commissions/downline?month=${encodeURIComponent(selectedMonth)}`,
        );
        setDownline(detail.items);
      } else setDownline([]);
    } catch (caught) {
      setData(null);
      setDownline([]);
      if (caught instanceof ApiRequestError && caught.status === 423) setClosed(true);
      else setError(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    document.title = text.title;
  }, [text.title]);
  useEffect(() => {
    void load();
  }, []);

  function applyMonth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(month);
  }

  async function downloadStatement() {
    setNotice('');
    try {
      const response = await fetch(
        `/api/v1/commissions/statement?month=${encodeURIComponent(month)}&format=pdf`,
        { credentials: 'include', headers: { accept: 'application/pdf' } },
      );
      if (!response.ok) {
        if (response.status === 423) setClosed(true);
        else setError(true);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `commission-${month}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(text.downloadReady);
    } catch {
      setError(true);
    }
  }

  async function downloadAnnualSummary() {
    setNotice('');
    try {
      const response = await fetch(
        `/api/v1/commissions/annual.csv?financialYear=${encodeURIComponent(financialYear)}`,
        { credentials: 'include', headers: { accept: 'text/csv' } },
      );
      if (!response.ok) {
        if (response.status === 423) setClosed(true);
        else setError(true);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `commission-summary-${financialYear}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(text.annualDownloadReady);
    } catch {
      setError(true);
    }
  }

  const money = (paise: number) =>
    new Intl.NumberFormat(hindi ? 'hi-IN' : 'en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(paise / 100);
  const date = (value: string) =>
    new Intl.DateTimeFormat(hindi ? 'hi-IN' : 'en-IN', {
      dateStyle: 'medium',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(value));

  return (
    <main className="admin-content commission-page" aria-labelledby="commission-page-title">
      <header className="page-heading commission-page__heading">
        <div>
          <p className="eyebrow">{text.eyebrow}</p>
          <h1 id="commission-page-title">{text.title}</h1>
          <p>{text.intro}</p>
        </div>
        <Button tone="quiet" aria-label={text.language} onClick={() => setHindi((value) => !value)}>
          {hindi ? 'English' : 'हिन्दी'}
        </Button>
      </header>

      <form className="commission-period" onSubmit={applyMonth}>
        <FormField id="commission-month" label={text.month}>
          <Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </FormField>
        <Button type="submit" disabled={loading || !month}>
          {text.viewMonth}
        </Button>
        <Button
          type="button"
          tone="quiet"
          disabled={loading || !data}
          onClick={() => void downloadStatement()}
        >
          {text.downloadPdf}
        </Button>
      </form>
      <div className="commission-period commission-period--annual">
        <FormField id="commission-financial-year" label={text.financialYear}>
          <Input
            value={financialYear}
            onChange={(event) => setFinancialYear(event.target.value)}
            inputMode="numeric"
            pattern="[0-9]{4}-[0-9]{2}"
            maxLength={7}
          />
        </FormField>
        <Button
          type="button"
          tone="quiet"
          disabled={loading || !data || !/^\d{4}-\d{2}$/u.test(financialYear)}
          onClick={() => void downloadAnnualSummary()}
        >
          {text.downloadAnnualCsv}
        </Button>
      </div>

      {notice ? <Toast tone="success">{notice}</Toast> : null}
      {error ? (
        <Toast tone="error">
          {text.error}
          <Button tone="quiet" onClick={() => void load()}>
            {text.retry}
          </Button>
        </Toast>
      ) : null}
      {loading ? <Skeleton label={text.loading} lines={4} /> : null}
      {closed ? <EmptyState title={text.closedTitle} description={text.closedDescription} /> : null}
      {!loading && !closed && data ? (
        <>
          <section className="commission-summary" aria-label={text.summary}>
            {[
              [text.credits, data.creditTotalPaise],
              [text.reversals, data.reversalTotalPaise],
              [text.net, data.netPaise],
            ].map(([label, amount]) => (
              <Card className="commission-summary__item" key={String(label)}>
                <span>{label}</span>
                <strong>{money(Number(amount))}</strong>
              </Card>
            ))}
          </section>
          <Card className="commission-list-card">
            <div className="commission-section-heading">
              <div>
                <p className="eyebrow">{text.activityEyebrow}</p>
                <h2>{text.activityTitle}</h2>
              </div>
              <span>{data.rows.length}</span>
            </div>
            {data.rows.length ? (
              <div className="commission-rows">
                {data.rows.map((row, index) => (
                  <article
                    className="commission-row"
                    key={`${row.orderNumber}-${row.ledgerType}-${index}`}
                  >
                    <div>
                      <strong>{row.orderNumber}</strong>
                      <span>
                        {text.level.replace('{level}', String(row.level + 1))} ·{' '}
                        {date(row.postedAt)}
                      </span>
                    </div>
                    <div>
                      <strong>{money(row.amountPaise)}</strong>
                      <span>
                        {row.ledgerType === 'commission_reversal' ? text.reversal : text.credit}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="commission-empty-inline">{text.noActivity}</p>
            )}
          </Card>
          {canViewDownline ? (
            <Card className="commission-list-card">
              <div className="commission-section-heading">
                <div>
                  <p className="eyebrow">{text.downlineEyebrow}</p>
                  <h2>{text.downlineTitle}</h2>
                  <p>{text.downlineDescription}</p>
                </div>
              </div>
              {downline.length ? (
                <div className="commission-rows">
                  {downline.map((item, index) => (
                    <article
                      className="commission-row"
                      key={`${item.partnerCode}-${item.orderNumber}-${index}`}
                    >
                      <div>
                        <strong>
                          {item.partnerCode} · {item.tier}
                        </strong>
                        <span>
                          {item.orderNumber} · {date(item.createdAt)}
                        </span>
                      </div>
                      <div>
                        <strong>{money(item.amountPaise)}</strong>
                        <span>
                          {item.hasScopedOverride
                            ? text.override.replace('{scope}', item.ruleScope)
                            : text.baseRule}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="commission-empty-inline">{text.noDownline}</p>
              )}
            </Card>
          ) : null}
        </>
      ) : null}
    </main>
  );
}

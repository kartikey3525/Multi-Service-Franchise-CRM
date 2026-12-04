import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Summary = {
  leadFunnel: Array<{ stage: string; count: number }>;
  dueThisWeek: {
    reminderCount: number;
    followUpCount: number;
    total: number;
    from: string;
    through: string;
  };
};
const copy = { en: en.crmDashboard, hi: hi.crmDashboard };

export function PartnerDashboardPage() {
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState(false);
  const text = copy[language];
  async function load() {
    setError(false);
    try {
      setData(await apiRequest<Summary>('/crm/dashboard'));
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const labels = text.stages;
  const date = (value: string) =>
    new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(value));
  const totalLeads = data?.leadFunnel.reduce((sum, item) => sum + item.count, 0) ?? 0;
  return (
    <main
      className="partner-dashboard page-shell"
      aria-labelledby="dashboard-title"
      aria-busy={!data && !error}
    >
      <header className="partner-dashboard__header">
        <div>
          <p className="eyebrow">{text.eyebrow}</p>
          <h1 id="dashboard-title">{text.title}</h1>
          <p>{text.intro}</p>
        </div>
        <button
          type="button"
          className="button button--quiet"
          aria-label={text.language}
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
        >
          {language === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>
      {error ? (
        <section className="dashboard-state" role="alert">
          <h2>{text.errorTitle}</h2>
          <p>{text.errorText}</p>
          <button className="button" onClick={() => void load()}>
            {text.retry}
          </button>
        </section>
      ) : !data ? (
        <section className="dashboard-skeleton" aria-label={text.loading}>
          <span />
          <span />
          <span />
        </section>
      ) : (
        <>
          <section className="dashboard-week panel" aria-labelledby="dashboard-week-title">
            <div>
              <p className="eyebrow">{text.weekEyebrow}</p>
              <h2 id="dashboard-week-title">{text.weekTitle}</h2>
              <p>
                {date(data.dueThisWeek.from)} –{' '}
                {date(new Date(new Date(data.dueThisWeek.through).getTime() - 1).toISOString())}
              </p>
            </div>
            <strong className="dashboard-week__total">{data.dueThisWeek.total}</strong>
            <div className="dashboard-week__breakdown">
              <span>
                {text.reminders}
                <b>{data.dueThisWeek.reminderCount}</b>
              </span>
              <span>
                {text.followUps}
                <b>{data.dueThisWeek.followUpCount}</b>
              </span>
            </div>
          </section>
          <section className="dashboard-funnel panel" aria-labelledby="dashboard-funnel-title">
            <header>
              <div>
                <p className="eyebrow">{text.funnelEyebrow}</p>
                <h2 id="dashboard-funnel-title">{text.funnelTitle}</h2>
              </div>
              <span className="dashboard-funnel__total">
                {totalLeads} {text.leadsTotal}
              </span>
            </header>
            {totalLeads === 0 ? (
              <div className="dashboard-state dashboard-state--compact">
                <h3>{text.emptyTitle}</h3>
                <p>{text.emptyText}</p>
                <a className="button button--quiet" href="/partner/leads">
                  {text.leadsLink}
                </a>
              </div>
            ) : (
              <ol className="dashboard-funnel__list">
                {data.leadFunnel.map((item) => (
                  <li key={item.stage}>
                    <span>{labels[item.stage as keyof typeof labels] ?? item.stage}</span>
                    <div className="dashboard-funnel__track">
                      <span style={{ width: `${Math.max(2, (item.count / totalLeads) * 100)}%` }} />
                    </div>
                    <b>{item.count}</b>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </main>
  );
}

import messages from '../../messages/en.json';
import { AreaLayout } from '../../components/AreaLayout';
import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

export function HomePage() {
  useDocumentTitle(messages.homePage.pageTitle);
  return (
    <AreaLayout area="public">
      <div className="public-home">
        <section className="hero" aria-labelledby="home-title">
          <div className="hero-copy">
            <p className="eyebrow">{messages.homePage.eyebrow}</p>
            <h1 id="home-title">{messages.publicTitle}</h1>
            <p className="hero-description">{messages.publicBody}</p>
            <div className="hero-actions">
              <Link className="button" to="/apply">
                {messages.apply}
              </Link>
              <Link className="text-link" to="/services">
                {messages.homePage.exploreServices} <span aria-hidden="true">→</span>
              </Link>
            </div>
            <p className="hero-footnote">{messages.homePage.reviewNote}</p>
          </div>
          <aside className="home-route-card" aria-label={messages.homePage.workflowLabel}>
            <div className="route-card-heading">
              <span className="route-card-index">01 / 03</span>
              <span className="route-card-mark" aria-hidden="true">
                ↗
              </span>
            </div>
            <h2>{messages.homePage.workflowTitle}</h2>
            <ol className="home-route-list">
              {messages.homePage.steps.map((step, index) => (
                <li key={step.title}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <p>{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <Link className="route-card-link" to="/plans">
              {messages.homePage.planLink} <span aria-hidden="true">↗</span>
            </Link>
          </aside>
        </section>
        <section className="home-capabilities" aria-label={messages.homePage.capabilitiesLabel}>
          <p className="eyebrow">{messages.homePage.capabilitiesEyebrow}</p>
          <div className="capability-grid">
            {messages.homePage.capabilities.map((item, index) => (
              <article className="capability-item" key={item.title}>
                <span className="capability-number">0{index + 1}</span>
                <h2>{item.title}</h2>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </AreaLayout>
  );
}

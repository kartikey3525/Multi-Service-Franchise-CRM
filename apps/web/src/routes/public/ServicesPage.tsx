import { Link } from 'react-router-dom';
import { AreaLayout } from '../../components/AreaLayout';
import { EmptyState } from '../../components/ui';
import messages from '../../messages/en.json';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

export function ServicesPage() {
  const copy = messages.servicesPage;
  useDocumentTitle(copy.pageTitle);
  return (
    <AreaLayout area="public">
      <main className="public-page public-catalogue" aria-labelledby="services-title">
        <header className="public-page-heading">
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 id="services-title">{copy.title}</h1>
          <p>{copy.description}</p>
        </header>
        <aside className="review-banner" role="note" aria-labelledby="catalogue-review-heading">
          <span className="review-banner-mark" aria-hidden="true">
            i
          </span>
          <div>
            <h2 id="catalogue-review-heading">{copy.reviewHeading}</h2>
            <p>{copy.reviewNote}</p>
          </div>
          <span className="review-banner-status">{copy.reviewStatus}</span>
        </aside>
        <EmptyState
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          action={
            <div className="public-empty-actions">
              <Link className="button" to="/apply">
                {messages.apply}
              </Link>
              <Link className="text-link" to="/plans">
                {copy.plansLink} →
              </Link>
            </div>
          }
        />
      </main>
    </AreaLayout>
  );
}

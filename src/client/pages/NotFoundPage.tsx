import { ArrowLeft, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, PageHeader, Panel } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="page-stack not-found-page">
      <PageHeader
        eyebrow="Archive routing note · 404"
        title="This desk drawer has no matching folio."
        introduction="The local address may be incomplete, or the research record may have been archived."
      />
      <Panel>
        <EmptyState
          kind="search"
          title="Local route not found"
          detail="Return to the desk overview or search the verified repository."
          action={
            <div className="button-row">
              <Link className="button button--primary" to="/">
                <ArrowLeft aria-hidden="true" /> Desk overview
              </Link>
              <Link className="button button--secondary" to="/repository">
                <Compass aria-hidden="true" /> Search repository
              </Link>
            </div>
          }
        />
      </Panel>
    </div>
  );
}

import { Link } from 'react-router-dom';
import { EmptyState } from './ui';

export default function NotFoundPage() {
  return (
    <div className="container page">
      <EmptyState title="Page not found" action={<Link className="button button-primary" to="/">Go home</Link>}>
        That page doesn’t exist. It may have moved, or the link may be mistyped.
      </EmptyState>
    </div>
  );
}

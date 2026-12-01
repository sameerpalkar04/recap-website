import type { ReactNode } from 'react';

interface Props {
  /** Big status label, e.g. "404". */
  code?: string;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** Shown below the actions, e.g. helpful links. */
  footer?: ReactNode;
}

/** Shared layout for not-found, crash, offline and server error screens. */
export default function ErrorPage({ code, title, children, actions, footer }: Props) {
  return (
    <div className="container page error-page">
      <div className="error-card">
        {code && <p className="error-code" aria-hidden="true">{code}</p>}
        <h1>{title}</h1>
        {children && <div className="error-message">{children}</div>}
        {actions && <div className="error-actions">{actions}</div>}
        {footer && <div className="error-footer">{footer}</div>}
      </div>
    </div>
  );
}

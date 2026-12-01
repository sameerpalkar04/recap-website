import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import ErrorPage from './ErrorPage';

const RELOAD_FLAG = 'afterword:reloaded-for-update';

/** After a new deploy, old pages can ask for code files that no longer exist. A reload fixes it. */
function isStaleBuildError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|error loading dynamically/i.test(message);
}

interface Props { children: ReactNode; /** Changing this (e.g. the current path) clears the error. */ resetKey?: string }
interface State { error: Error | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page crashed:', error, info.componentStack);
    if (isStaleBuildError(error)) {
      let alreadyReloaded = false;
      try { alreadyReloaded = sessionStorage.getItem(RELOAD_FLAG) === '1'; sessionStorage.setItem(RELOAD_FLAG, '1'); } catch { /* storage unavailable */ }
      if (!alreadyReloaded) window.location.reload();
    }
  }

  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleBuildError(error);
    return (
      <ErrorPage
        code={stale ? undefined : 'Oops'}
        title={stale ? 'Afterword has been updated' : 'Something went wrong'}
        actions={<>
          <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Reload page</button>
          <a className="button button-secondary" href="/">Go home</a>
        </>}
      >
        {stale
          ? 'A newer version is available. Reload to continue.'
          : 'This page hit an unexpected problem. Reloading usually fixes it. If it keeps happening, try again in a few minutes.'}
      </ErrorPage>
    );
  }
}

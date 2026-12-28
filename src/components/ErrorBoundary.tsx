import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application error:', error, info);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    let message = 'Something went wrong while loading your billing data.';
    try {
      const parsed = JSON.parse(this.state.error.message) as { error?: string };
      if (parsed?.error) message = parsed.error;
    } catch {
      if (this.state.error.message) message = this.state.error.message;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-5">
        <div className="glass-card rounded-3xl p-6 max-w-md w-full text-center">
          <h2 className="text-xl font-bold mb-2">Unable to continue</h2>
          <p className="text-sm text-[var(--mut)] mb-5 break-words">{message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full py-3 rounded-full font-semibold bg-[var(--ink)] text-[var(--bg)] cursor-pointer"
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}

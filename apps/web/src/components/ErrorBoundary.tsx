import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.'
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[TRINEX UI ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full bg-background text-gray-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full glass-panel rounded-2xl p-6 border border-rose-500/40 space-y-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6 text-rose-400" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">TRINEX Encountered an Error</h2>
              <p className="text-xs text-gray-400 break-words">{this.state.errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-accent-violet hover:bg-violet-600 text-xs font-semibold text-white inline-flex items-center gap-2 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Recover Interface</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

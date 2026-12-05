import React from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { toArabicErrorMessage } from '../../lib/firestoreError';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: toArabicErrorMessage(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('MINDRA ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      const isEn =
        typeof document !== 'undefined' && document.documentElement.lang === 'en';
      return (
        <div
          dir={isEn ? 'ltr' : 'rtl'}
          className="min-h-dvh flex items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center shadow-[var(--shadow-soft)]">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold mb-2">
              {isEn ? 'Something went wrong' : 'حدث خلل غير متوقع'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-full mindra-gradient-bg px-5 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" />
              <span>{isEn ? 'Reload page' : 'إعادة تحميل الصفحة'}</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

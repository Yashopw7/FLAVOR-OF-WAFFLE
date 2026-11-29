import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#140B08] text-[#FAF4EC] flex items-center justify-center px-6">
          <div className="max-w-md w-full rounded-3xl bg-[#1F120D] border border-[#D49B54]/30 p-7 text-center space-y-4">
            <p className="text-xs uppercase tracking-widest text-[#D49B54] font-semibold">
              Flavor of Waffle
            </p>
            <h1 className="font-display text-2xl font-semibold">Something went wrong</h1>
            <p className="text-sm text-[#E9DCCB]/80 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] transition-colors cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

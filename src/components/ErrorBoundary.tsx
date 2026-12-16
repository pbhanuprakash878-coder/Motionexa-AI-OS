import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  details: string | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = 'An unexpected application error occurred.';
    let details: string | null = error.message || null;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.operationType && parsed.error) {
        message = `Database access error during ${parsed.operationType} on ${parsed.path || 'collection'}.`;
        details = parsed.error;
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message, details };
  }

  componentDidCatch(error: Error) {
    console.error('Motionexa OS ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#090A0C] text-[#F4F5F7] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-[#13161B] border border-white/[0.1] rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-[#F4F5F7]">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <h1 className="text-lg font-semibold text-[#F4F5F7]">Motionexa OS interrupted</h1>
          </div>
          <p className="text-sm text-[#A1A8B6] leading-relaxed">{this.state.message}</p>
          {this.state.details && (
            <div className="bg-[#0E1014] border border-white/[0.08] rounded-lg p-3 text-xs font-mono text-[#A1A8B6] break-words">
              {this.state.details}
            </div>
          )}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F4F5F7] hover:bg-[#E2E5EC] text-[#090A0C] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      </div>
    );
  }
}

import {Component, type ErrorInfo, type ReactNode} from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {hasError: false};

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return {hasError: true};
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Application Error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#060305] text-white flex flex-col items-center justify-center p-6 text-center gap-4"
        >
          <h1 className="text-xl sm:text-2xl font-bold">حدث خطأ غير متوقع</h1>
          <p className="text-sm text-zinc-400 max-w-md">
            يرجى إعادة تحميل الصفحة للمتابعة بسلاسة.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-6 py-2.5 rounded-full bg-gradient-to-l from-[#ff2952] to-[#be123c] hover:from-[#ff4066] hover:to-[#e11d48] text-white text-sm font-bold shadow-[0_10px_28px_-8px_rgba(255,31,75,0.65)] cursor-pointer transition-all"
          >
            إعادة التحميل
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

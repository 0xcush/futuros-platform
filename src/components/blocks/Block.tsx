import { Component, type ReactNode } from "react";
import { useT } from "../../i18n/I18nProvider";

export function Block({
  title,
  subtitle,
  right,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel p-5 ${className}`}>
      <header className="flex items-baseline justify-between mb-4">
        <div>
          <h2 className="text-sm font-medium text-ink uppercase tracking-wide">{title}</h2>
          {subtitle && <p className="text-xs text-ink-mute mt-1">{subtitle}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}

export function BlockSkeleton({ height = 180 }: { height?: number }) {
  return (
    <div className="panel p-5">
      <div className="skeleton w-32 h-3 mb-4" />
      <div className="skeleton w-full" style={{ height }} />
    </div>
  );
}

interface ErrState { error: Error | null }

export class BlockErrorBoundary extends Component<{ children: ReactNode; label: string }, ErrState> {
  state: ErrState = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  reset = () => this.setState({ error: null });
  render() {
    if (this.state.error) return <BlockErrorPanel label={this.props.label} message={this.state.error.message} onRetry={this.reset} />;
    return this.props.children;
  }
}

function BlockErrorPanel({ label, message, onRetry }: { label: string; message: string; onRetry: () => void }) {
  const t = useT();
  return (
    <section className="panel p-5 border-bad/40">
      <h2 className="text-sm font-medium text-bad uppercase tracking-wide mb-2">{label}</h2>
      <p className="text-xs text-ink-mute mb-3 font-mono">{message}</p>
      <button
        className="text-xs px-3 py-1 border border-line rounded hover:bg-bg-soft"
        onClick={onRetry}
      >
        {t("common.retry")}
      </button>
    </section>
  );
}

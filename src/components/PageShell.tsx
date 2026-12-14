import { useT } from "@/i18n/I18nProvider";
import { TopNav } from "@/components/TopNav";

interface Props {
  crumb: string;
  title?: string;
  /** @deprecated retained for callsite compatibility; share-link UI is now in TopNav. */
  showShare?: boolean;
  /** Optional max-width for main content (default 960px). */
  width?: "narrow" | "wide" | "full";
  children: React.ReactNode;
}

export function PageShell({ crumb, title, width = "narrow", children }: Props) {
  const t = useT();
  const widthClass =
    width === "wide" ? "max-w-[1200px]" : width === "full" ? "max-w-none" : "max-w-[960px]";
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      <TopNav crumb={crumb} />

      <main className={`flex-1 ${widthClass} w-full mx-auto px-4 md:px-6 py-8 md:py-10`}>
        {title && <h1 className="text-3xl md:text-4xl font-bold tracking-tight mb-3">{title}</h1>}
        {children}
      </main>

      {/* pb-safe-nav: the footer is the page's last row, so it carries the
          clearance for the fixed MobileNav tab bar (below lg). */}
      <footer className="border-t border-[var(--hairline)] mt-8 px-4 md:px-6 pt-4 pb-safe-nav kicker">
        {t("footer.nonalignment")}
      </footer>
    </div>
  );
}

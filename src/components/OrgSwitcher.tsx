// Header organization switcher. "Personal" is the no-org state; the
// last option leads to /cuenta/organizacion to create one. The compact bar
// select shows from sm up (the bar has no room below it); the hamburger sheet
// carries the "sheet" variant instead. State comes from
// the session store (useSession / useActiveOrg); the org list is a plain
// fetch to /api/orgs, so the Better Auth SDK stays out of the entry bundle.
// After set-active succeeds the session is re-read (switchActiveOrg), then every
// cached query is refetched so org-scoped lists follow the new space.
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/auth/AuthProvider";
import { orgApi, switchActiveOrg } from "@/auth/org-api";
import { toast } from "@/components/ui/Toast";
import { useLang, useT } from "@/i18n/I18nProvider";
import { track } from "@/lib/analytics";

const NEW_VALUE = "__new__";

export function OrgSwitcher({ variant = "compact" }: { variant?: "compact" | "sheet" }) {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { status, session } = useSession();
  const authed = status === "authed";
  const orgs = useQuery({ queryKey: ["orgs"], queryFn: orgApi.list, enabled: authed, staleTime: 60_000 });
  const sorted = useMemo(() => [...(orgs.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, lang)), [orgs.data, lang]);

  if (!authed) return null;
  // A pointer to an org the user left reads as Personal.
  const pointer = session?.activeOrganizationId ?? "";
  const activeId = sorted.some((o) => o.id === pointer) ? pointer : "";

  const onPick = async (value: string) => {
    if (value === NEW_VALUE) {
      void navigate({ to: "/cuenta/organizacion" });
      return;
    }
    if (value === activeId) return;
    try {
      await switchActiveOrg(value === "" ? null : value);
      track("org_switch", { to: value === "" ? "personal" : "org" });
      await qc.invalidateQueries();
    } catch {
      toast(t("routes-org.switch_error"), { tone: "warn" });
    }
  };

  const cls =
    variant === "sheet"
      ? "bg-transparent border border-[var(--hairline)] rounded px-2 py-1 text-sm text-[var(--ink)] max-w-[220px]"
      : "hidden sm:block bg-transparent font-mono text-[10px] tracking-[0.18em] uppercase leading-none text-[var(--ink-2)] hover:text-[var(--ink)] focus:outline-none focus-visible:underline focus-visible:underline-offset-4 max-w-[140px] truncate";

  return (
    <select aria-label={t("routes-org.switcher_label")} className={cls} value={activeId} onChange={(e) => void onPick(e.target.value)}>
      <option value="">{t("routes-org.personal")}</option>
      {sorted.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
      <option value={NEW_VALUE}>{t("routes-org.switcher_new")}</option>
    </select>
  );
}

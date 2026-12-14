// Left column of /chat: new, search, scope filter (the org filter), and the day-grouped list with
// rename / share / delete on the rows the viewer owns.
import { useLang, useT } from "@/i18n/I18nProvider";
import { fmtDateShort } from "@/lib/format";
import type { ConversationGroup, GroupKey } from "@/lib/conversation-groups";
import type { ListScope } from "@/lib/conversations-api";
import type { ConversationSummary } from "@server/chat/types";

interface Props {
  groups: ConversationGroup<ConversationSummary>[];
  activeId: string | null;
  scope: ListScope;
  onScope: (s: ListScope) => void;
  q: string;
  onQ: (q: string) => void;
  loading: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRename: (c: ConversationSummary) => void;
  onDelete: (c: ConversationSummary) => void;
  onToggleShare: (c: ConversationSummary) => void;
  onRetryList: () => void;
}

const GROUP_LABEL: Record<GroupKey, string> = {
  today: "routes-chat.group_today",
  yesterday: "routes-chat.group_yesterday",
  week: "routes-chat.group_week",
  month: "routes-chat.group_month",
  older: "routes-chat.group_older",
};

const ACTION = "rounded px-1.5 py-0.5 text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--paper-2)]";

export function ConversationSidebar(p: Props) {
  const t = useT();
  const { lang } = useLang();
  return (
    <aside
      aria-label={t("routes-chat.list_label")}
      className="flex flex-col gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--bg)] p-3 md:sticky md:top-4 md:max-h-[calc(100vh-6rem)]"
    >
      <button
        type="button"
        onClick={p.onNew}
        className="rounded-xl bg-[var(--accent)] px-3 py-2 text-[13px] font-medium text-[var(--bg)] hover:bg-[var(--accent-2)] transition-colors"
      >
        + {t("routes-chat.new")}
      </button>
      <input
        type="search"
        value={p.q}
        onChange={(e) => p.onQ(e.target.value)}
        placeholder={t("routes-chat.search")}
        aria-label={t("routes-chat.search")}
        className="w-full rounded-lg border border-[var(--hairline)] bg-[var(--paper)] px-2.5 py-1.5 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[color-mix(in_srgb,var(--accent)_45%,transparent)]"
      />
      <label className="flex items-center gap-2 text-[11px]">
        <span className="kicker shrink-0">{t("routes-chat.filter_label")}</span>
        <select
          value={p.scope}
          onChange={(e) => p.onScope(e.target.value as ListScope)}
          className="min-w-0 flex-1 rounded border border-[var(--hairline)] bg-transparent px-2 py-1 text-[12px]"
        >
          <option value="personal">{t("routes-chat.filter_personal")}</option>
          <option value="all">{t("routes-chat.filter_all")}</option>
        </select>
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {p.error ? (
          <p className="text-[12px] text-[var(--warn)]">
            {p.error}{" "}
            <button type="button" onClick={p.onRetryList} className="underline underline-offset-2">
              {t("routes-chat.retry")}
            </button>
          </p>
        ) : p.loading ? (
          <p className="text-[12px] opacity-60">{t("routes-chat.loading")}</p>
        ) : p.groups.length === 0 ? (
          <p className="text-[12px] opacity-60">{t("routes-chat.empty_list")}</p>
        ) : (
          p.groups.map((g) => (
            <section key={g.key} className="mb-3">
              <h3 className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--ink-3)]">{t(GROUP_LABEL[g.key])}</h3>
              <ul className="flex flex-col gap-1">
                {g.items.map((c) => {
                  const active = c.id === p.activeId;
                  return (
                    <li
                      key={c.id}
                      className={`rounded-lg border ${
                        active
                          ? "border-[color-mix(in_srgb,var(--accent)_45%,transparent)] bg-[var(--accent-soft)]"
                          : "border-transparent hover:bg-[var(--paper-2)]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => p.onOpen(c.id)}
                        aria-current={active ? "true" : undefined}
                        className="block w-full px-2.5 py-2 text-left"
                      >
                        <span className="block truncate text-[13px] leading-5 text-[var(--ink)]">{c.title}</span>
                        <span className="block text-[11px] text-[var(--ink-3)]">
                          {fmtDateShort(c.last_message_at, lang)}
                          {c.visibility === "org" ? ` · ${t("routes-chat.shared_badge")}` : ""}
                          {!c.mine ? ` · ${t("routes-chat.from_org")}` : ""}
                        </span>
                      </button>
                      {c.mine && (
                        <div className="flex flex-wrap gap-1 px-2 pb-2">
                          <button type="button" onClick={() => p.onRename(c)} className={ACTION}>
                            {t("routes-chat.rename")}
                          </button>
                          <button type="button" onClick={() => p.onToggleShare(c)} className={ACTION}>
                            {c.visibility === "org" ? t("routes-chat.unshare_org") : t("routes-chat.share_org")}
                          </button>
                          <button type="button" onClick={() => p.onDelete(c)} className={`${ACTION} hover:text-[var(--warn)]`}>
                            {t("routes-chat.delete")}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </aside>
  );
}
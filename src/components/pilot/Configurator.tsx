import type { PilotTemplate } from "@/types/pilot";
import { useT, useLang } from "@/i18n/I18nProvider";
import { pickSuffixed } from "@/lib/localize-geo";

export interface ConfiguratorProps {
  template: PilotTemplate;
  state: Record<string, number>;
  onChange: (state: Record<string, number>) => void;
}

export function Configurator({ template, state, onChange }: ConfiguratorProps) {
  const t = useT();
  const { lang } = useLang();
  const set = (key: string, value: number) => onChange({ ...state, [key]: value });

  return (
    <section className="bg-[var(--paper)] border border-[var(--hairline)] rounded-[2px] p-4">
      <header className="flex items-center justify-between mb-4">
        <h3 className="font-mono uppercase tracking-wider text-[11px] text-[var(--ink-3)]">
          {t("pilots.section.configurator")}
        </h3>
        <button
          onClick={() => onChange(Object.fromEntries(template.sliders.map((s) => [s.key, s.default])))}
          className="text-[10px] font-mono uppercase tracking-wider text-[var(--ink-3)] hover:text-[var(--accent-2)]"
        >
          {t("pilots.slider.reset")}
        </button>
      </header>

      <div className="space-y-4">
        {template.sliders.map((s) => (
          <SliderRow key={s.key} slider={s} value={state[s.key] ?? s.default} onChange={(v) => set(s.key, v)} />
        ))}
      </div>
    </section>
  );
}

function SliderRow({
  slider,
  value,
  onChange,
}: {
  slider: PilotTemplate["sliders"][number];
  value: number;
  onChange: (v: number) => void;
}) {
  const { lang } = useLang();
  const display = slider.options
    ? slider.options.find((o) => o.value === value)?.label ?? String(value)
    : `${value}${slider.unit ? " " + slider.unit : ""}`;

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <label className="text-xs text-[var(--ink-2)]">{pickSuffixed(slider, "label", lang)}</label>
        <output className="font-mono text-xs text-[var(--accent-2)]">{display}</output>
      </div>
      <input
        type="range"
        min={slider.min}
        max={slider.max}
        step={slider.step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        className="w-full accent-[var(--accent)] cursor-pointer"
      />
      {slider.options && (
        <div className="flex justify-between text-[10px] font-mono text-[var(--ink-3)] mt-0.5">
          {slider.options.map((o) => (
            <span key={o.value}>{o.label}</span>
          ))}
        </div>
      )}
    </div>
  );
}

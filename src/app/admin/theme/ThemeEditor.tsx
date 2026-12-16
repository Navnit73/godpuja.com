"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import {
  auditThemeContrast,
  BUTTON_STYLE_LABELS,
  BUTTON_STYLE_PRESETS,
  DEFAULT_THEME,
  FONT_DISPLAY_PRESETS,
  FONT_DISPLAY_STACKS,
  FONT_SANS_PRESETS,
  FONT_SANS_STACKS,
  HEX_COLOR_RE,
  RADIUS_PRESETS,
  RADIUS_SCALE,
  SHADOW_PRESETS,
  SHADOW_SCALE,
  THEME_PRESETS,
  themeToCssVars,
  type StoreTheme,
} from "@/lib/theme";
import { storeThemeSchema } from "@/lib/validation/theme";
import type { AdminThemeSettings } from "@/server/services/theme";

function ColorField({
  label,
  hint,
  value,
  error,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  error?: string;
  onChange: (hex: string) => void;
}) {
  const id = useId();
  const pickerValue = HEX_COLOR_RE.test(value) ? value : "#000000";
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} color picker`}
          value={pickerValue}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-md border border-input-border bg-surface p-1"
        />
        <input
          id={id}
          type="text"
          value={value}
          maxLength={7}
          spellCheck={false}
          aria-invalid={!!error}
          onChange={(e) => onChange(e.target.value.trim().toLowerCase())}
          className="input font-mono text-sm"
        />
      </div>
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

export default function ThemeEditor({ initial }: { initial: AdminThemeSettings }) {
  const router = useRouter();
  const toast = useToast();
  const { updatedAt: initialVersion, ...initialTheme } = initial;
  const [version, setVersion] = useState(initialVersion);
  const [f, setF] = useState<StoreTheme>(initialTheme);
  const [dirty, setDirty] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edits = useRef(0);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<StoreTheme>) => {
    setF((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    edits.current++;
  };

  const checks = useMemo(() => auditThemeContrast(f), [f]);
  const failedChecks = useMemo(() => checks.filter((c) => !c.pass), [checks]);
  const previewVars = useMemo(() => themeToCssVars(f) as React.CSSProperties, [f]);

  function applyPreset(preset: StoreTheme) {
    setF({ ...preset, announcementEnabled: f.announcementEnabled, announcementText: f.announcementText });
    setErrs({});
    setGeneral(null);
    setDirty(true);
    edits.current++;
  }

  function resetDefaults() {
    setF({ ...DEFAULT_THEME });
    setErrs({});
    setGeneral(null);
    setDirty(true);
    edits.current++;
  }

  async function save() {
    setGeneral(null);
    const parsed = storeThemeSchema.safeParse(f);
    if (!parsed.success) {
      const m: Record<string, string> = {};
      for (const issue of parsed.error.issues) m[issue.path.join(".") || "_"] ??= issue.message;
      setErrs(m);
      setGeneral("Fix the highlighted theme or WCAG contrast issues before saving.");
      return;
    }
    setErrs({});
    setBusy(true);
    const rev = edits.current;
    try {
      const saved = await api.put<AdminThemeSettings>("/admin/theme", { ...parsed.data, baseUpdatedAt: version });
      setVersion(saved.updatedAt);
      if (edits.current === rev) setDirty(false);
      toast("Storefront theme published");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        if (e.fields) setErrs(e.fields);
        setGeneral(e.message);
      } else {
        setGeneral("Could not save theme settings");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        {general && <p role="alert" className="alert-error">{general}</p>}

        <section className="card space-y-4 p-4" aria-labelledby="presets-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="presets-heading" className="font-sans text-lg font-semibold">Starter presets</h2>
              <p className="text-sm text-muted">One-click WCAG AA palettes to start from, then fine-tune any token below.</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={resetDefaults}>Reset to GodPuja default</Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.theme)}
                className="flex flex-col gap-2 rounded-lg border border-sandal-200 bg-surface p-3 text-left transition-colors hover:border-primary"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-foreground">{p.name}</span>
                  <span className="flex items-center gap-1" aria-hidden="true">
                    {[p.theme.background, p.theme.primary, p.theme.cta, p.theme.darkPanel].map((c, idx) => (
                      <span key={idx} className="h-4 w-4 rounded-sm border border-black/15" style={{ backgroundColor: c }} />
                    ))}
                  </span>
                </div>
                <span className="text-xs text-muted">{p.description}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card space-y-4 p-4" aria-labelledby="brand-colors-heading">
          <div>
            <h2 id="brand-colors-heading" className="font-sans text-lg font-semibold">Brand &amp; action colors</h2>
            <p className="text-sm text-muted">Controls CTA buttons, links, active states, focus rings and dark header/footer panels.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ColorField label="CTA fill" hint="Add to cart, Checkout, Pay" value={f.cta} error={errs.cta} onChange={(v) => set({ cta: v })} />
            <ColorField label="CTA text" hint="Text on CTA buttons (>= 4.5:1)" value={f.ctaForeground} error={errs.ctaForeground} onChange={(v) => set({ ctaForeground: v })} />
            <ColorField label="Primary brand" hint="Links, outline buttons, active chips" value={f.primary} error={errs.primary} onChange={(v) => set({ primary: v })} />
            <ColorField label="Primary text" hint="Text on primary-filled chips & buttons" value={f.primaryForeground} error={errs.primaryForeground} onChange={(v) => set({ primaryForeground: v })} />
            <ColorField label="Focus accent" hint="Keyboard focus ring & highlights (>= 3:1)" value={f.accent} error={errs.accent} onChange={(v) => set({ accent: v })} />
            <ColorField label="Dark panel" hint="Announcement bar, footer & dark bands" value={f.darkPanel} error={errs.darkPanel} onChange={(v) => set({ darkPanel: v })} />
          </div>
        </section>

        <section className="card space-y-4 p-4" aria-labelledby="surface-colors-heading">
          <div>
            <h2 id="surface-colors-heading" className="font-sans text-lg font-semibold">Surfaces, text &amp; borders</h2>
            <p className="text-sm text-muted">Controls page canvas, cards, tinted sections, typography contrast and form outlines.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ColorField label="Page background" value={f.background} error={errs.background} onChange={(v) => set({ background: v })} />
            <ColorField label="Card surface" value={f.surface} error={errs.surface} onChange={(v) => set({ surface: v })} />
            <ColorField label="Soft panel / image plate" value={f.surfaceMuted} error={errs.surfaceMuted} onChange={(v) => set({ surfaceMuted: v })} />
            <ColorField label="Primary text" value={f.foreground} error={errs.foreground} onChange={(v) => set({ foreground: v })} />
            <ColorField label="Muted / secondary text" value={f.muted} error={errs.muted} onChange={(v) => set({ muted: v })} />
            <ColorField label="Card & divider border" value={f.border} error={errs.border} onChange={(v) => set({ border: v })} />
            <ColorField label="Form input border" hint=">= 3:1 against card surface" value={f.inputBorder} error={errs.inputBorder} onChange={(v) => set({ inputBorder: v })} />
          </div>
        </section>

        <section className="card space-y-4 p-4" aria-labelledby="typography-shape-heading">
          <div>
            <h2 id="typography-shape-heading" className="font-sans text-lg font-semibold">Typography, buttons &amp; surfaces</h2>
            <p className="text-sm text-muted">Optional Google Fonts only download when selected, keeping default pages lightweight.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Display / heading font"
              value={f.fontDisplay}
              error={errs.fontDisplay}
              onChange={(e) => set({ fontDisplay: e.target.value as StoreTheme["fontDisplay"] })}
            >
              {FONT_DISPLAY_PRESETS.map((k) => (
                <option key={k} value={k}>{FONT_DISPLAY_STACKS[k].label}</option>
              ))}
            </Select>
            <Select
              label="Body font"
              value={f.fontSans}
              error={errs.fontSans}
              onChange={(e) => set({ fontSans: e.target.value as StoreTheme["fontSans"] })}
            >
              {FONT_SANS_PRESETS.map((k) => (
                <option key={k} value={k}>{FONT_SANS_STACKS[k].label}</option>
              ))}
            </Select>
            <Select
              label="Corner radius"
              value={f.radiusPreset}
              error={errs.radiusPreset}
              onChange={(e) => set({ radiusPreset: e.target.value as StoreTheme["radiusPreset"] })}
            >
              {RADIUS_PRESETS.map((k) => (
                <option key={k} value={k}>{RADIUS_SCALE[k].label}</option>
              ))}
            </Select>
            <Select
              label="Primary button style"
              value={f.buttonStyle}
              error={errs.buttonStyle}
              onChange={(e) => set({ buttonStyle: e.target.value as StoreTheme["buttonStyle"] })}
            >
              {BUTTON_STYLE_PRESETS.map((k) => (
                <option key={k} value={k}>{BUTTON_STYLE_LABELS[k]}</option>
              ))}
            </Select>
            <Select
              label="Shadow / elevation preset"
              value={f.shadowPreset}
              error={errs.shadowPreset}
              onChange={(e) => set({ shadowPreset: e.target.value as StoreTheme["shadowPreset"] })}
            >
              {SHADOW_PRESETS.map((k) => (
                <option key={k} value={k}>{SHADOW_SCALE[k].label}</option>
              ))}
            </Select>
          </div>
        </section>

        <section className="card space-y-4 p-4" aria-labelledby="announcement-heading">
          <h2 id="announcement-heading" className="font-sans text-lg font-semibold">Announcement bar</h2>
          <label className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={f.announcementEnabled}
              onChange={(e) => set({ announcementEnabled: e.target.checked })}
              className="h-4 w-4 rounded border-input-border"
            />
            Show announcement bar at the top of the storefront
          </label>
          <Input
            label="Announcement message"
            value={f.announcementText}
            error={errs.announcementText}
            hint={`${f.announcementText.length}/160 characters`}
            maxLength={160}
            onChange={(e) => set({ announcementText: e.target.value })}
          />
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} loading={busy} disabled={!dirty || failedChecks.length > 0}>
            Save &amp; publish theme
          </Button>
          {failedChecks.length > 0 && (
            <p className="text-sm text-danger">
              {failedChecks.length} contrast check{failedChecks.length === 1 ? "" : "s"} below WCAG AA minimum.
            </p>
          )}
        </div>
      </div>

      {/* Live preview + WCAG AA contrast auditor */}
      <aside className="space-y-6 xl:sticky xl:top-20 xl:self-start">
        <section className="card overflow-hidden" aria-labelledby="preview-heading">
          <div className="border-b border-sandal-200 px-4 py-3">
            <h2 id="preview-heading" className="font-sans text-sm font-semibold">Live storefront preview</h2>
          </div>
          <div
            data-theme-preview="true"
            style={previewVars}
            className="bg-background font-sans text-foreground"
          >
            {f.announcementEnabled && f.announcementText.trim() && (
              <div className="bg-dark-panel px-3 py-2 text-center text-[11px] text-sandal-200">
                <span className="text-gold-300" aria-hidden="true">✦ </span>
                <span className="truncate">{f.announcementText}</span>
                <span className="text-gold-300" aria-hidden="true"> ✦</span>
              </div>
            )}
            <div className="space-y-4 p-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="font-display text-lg font-bold text-foreground">
                  God<span className="text-primary">Puja</span>
                </span>
                <span className="chip text-xs" aria-current="page">Puja Samagri</span>
              </div>

              <div className="rounded-lg border border-border bg-surface p-3 shadow-elev-2">
                <div className="flex aspect-[16/9] items-center justify-center rounded-md bg-sandal-100 text-xs font-medium text-muted">
                  Product image plate
                </div>
                <p className="mt-3 text-xs font-bold uppercase tracking-wider text-muted">Brass Diya Collection</p>
                <h3 className="mt-1 font-display text-lg font-bold text-foreground">Kuber Brass Akhand Diya</h3>
                <p className="mt-1 text-xs text-muted">Hand-crafted temple brass lamp with borosilicate glass shield.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="btn-primary btn-sm pointer-events-none">Add to cart · ₹699</span>
                  <span className="btn-outline btn-sm pointer-events-none">View details</span>
                </div>
              </div>

              <div>
                <label className="label text-xs" htmlFor="theme-preview-input">Sample input</label>
                <input
                  id="theme-preview-input"
                  readOnly
                  value="Search diyas, rudraksha, kits…"
                  className="input text-xs"
                />
              </div>
            </div>
            <div className="bg-dark-panel px-4 py-3 text-xs text-sandal-200">
              Footer &amp; dark panel preview · <span className="text-gold-300">Sacred heritage</span>
            </div>
          </div>
        </section>

        <section className="card space-y-3 p-4" aria-labelledby="contrast-heading">
          <div className="flex items-center justify-between">
            <h2 id="contrast-heading" className="font-sans text-sm font-semibold">WCAG 2.1 AA contrast</h2>
            <span className={failedChecks.length === 0 ? "badge-success" : "badge-danger"}>
              {failedChecks.length === 0 ? "All 12 pass" : `${failedChecks.length} failing`}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs">
            {checks.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-black/15 text-[10px] font-bold"
                    style={{ backgroundColor: c.bg, color: c.fg }}
                    aria-hidden="true"
                  >
                    A
                  </span>
                  <span className="truncate text-foreground">{c.label}</span>
                </span>
                <span className={`shrink-0 font-mono font-semibold ${c.pass ? "text-success" : "text-danger"}`}>
                  {c.ratio.toFixed(1)}:1
                </span>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}

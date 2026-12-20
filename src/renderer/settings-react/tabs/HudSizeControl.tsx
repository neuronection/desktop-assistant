import { useEffect, useState, type CSSProperties, type JSX } from 'react';
import { Button } from '@neuronection/assistant-ui/button';
import { SlidersHorizontal } from 'lucide-react';
import { TEXT, interpolate } from '@shared/constants/text';
import { SelectField } from './fields';
import type { AppConfig } from '@shared/config/AppConfig';
import {
  HUD_CUSTOM_LIMITS,
  HUD_SIZE_PRESETS,
  clampHudCustomSize,
  hudSizeTokens,
  type HudCustomSize,
  type HudSizePreset,
} from '@shared/speechHud';

export interface HudSizeControlProps {
  voice: AppConfig['voice'];
  onChange: (updates: Partial<AppConfig['voice']>) => void;
}

function presetCopy(): Record<HudSizePreset, { label: string; hint: string }> {
  return {
    compact: { label: TEXT.HUB_SIZE_COMPACT, hint: TEXT.HUB_SIZE_COMPACT_HINT },
    comfort: { label: TEXT.HUB_SIZE_COMFORT, hint: TEXT.HUB_SIZE_COMFORT_HINT },
    large: { label: TEXT.HUB_SIZE_LARGE, hint: TEXT.HUB_SIZE_LARGE_HINT },
  };
}

function metrics(size: { faceWidth: number; controlSize: number; textSize: number }): string {
  return interpolate(TEXT.HUB_SIZE_METRICS, {
    width: size.faceWidth,
    control: size.controlSize,
    text: size.textSize,
  });
}

type SizePreviewSlot = 'tile' | 'trigger';

function sizePreview(preset: HudSizePreset | 'custom', slot: SizePreviewSlot): JSX.Element {
  if (preset === 'custom') {
    return (
      <span className="flex h-full w-full items-center justify-center">
        <span
          className={`flex items-center justify-center rounded-[var(--as-radius-sm)] border border-dashed border-[var(--as-primary)]/60 bg-[var(--as-surface)] text-[var(--as-primary)] ${
            slot === 'tile' ? 'h-10 w-14' : 'size-6'
          }`}
        >
          <SlidersHorizontal className={slot === 'tile' ? 'size-5' : 'size-3.5'} aria-hidden="true" />
        </span>
      </span>
    );
  }
  const tokens = hudSizeTokens(preset);
  const geo =
    slot === 'tile'
      ? preset === 'compact'
        ? { width: 148, height: 40, dot: 10 }
        : preset === 'large'
          ? { width: 184, height: 48, dot: 13 }
          : { width: 164, height: 44, dot: 10 }
      : preset === 'compact'
        ? { width: 30, height: 14, dot: 4 }
        : preset === 'large'
          ? { width: 40, height: 18, dot: 5 }
          : { width: 34, height: 16, dot: 4 };
  const controlCount = slot === 'tile' ? 6 : 4;
  return (
    <span className="flex h-full w-full items-center justify-center">
      <span
        className={`flex max-h-[90%] max-w-[88%] flex-col items-center justify-center border border-[var(--as-primary)]/55 bg-[var(--as-surface)] ${
          slot === 'tile'
            ? 'gap-1.5 rounded-[7px] px-1.5 py-1 shadow-[var(--as-shadow-1)]'
            : 'gap-1 rounded-[4px] px-1 py-0.5'
        }`}
        style={{ width: geo.width, height: geo.height }}
      >
        <span
          className="w-[64%] rounded-full bg-[var(--as-muted-fg)]/50"
          style={{ height: tokens.textSize >= 13 ? (slot === 'tile' ? 5 : 3) : slot === 'tile' ? 4 : 2 }}
        />
        <span
          className="flex items-center justify-center"
          style={{ gap: slot === 'tile' ? Math.max(1, tokens.gap) : 1 }}
        >
          {Array.from({ length: controlCount }, (_, index) => (
            <span
              key={index}
              className="rounded-full bg-[var(--as-primary)]/75"
              style={{ width: geo.dot, height: geo.dot }}
            />
          ))}
        </span>
      </span>
    </span>
  );
}

function Preview({ size }: { size: ReturnType<typeof hudSizeTokens> }): JSX.Element {
  const style = {
    width: Math.min(size.faceWidth, 280),
    padding: 10,
    borderRadius: 30,
    background:
      'linear-gradient(165deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02) 48%, rgba(255,255,255,0) 70%), #11141d',
    border: '1px solid color-mix(in srgb, var(--as-primary) 44%, #333746)',
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 8px 22px rgba(0,0,0,0.32)',
    color: '#e7eaf3',
  } as CSSProperties;
  const line = {
    height: size.textSize * 1.28 * 3,
    overflow: 'hidden',
    fontSize: size.textSize,
    lineHeight: 1.28,
    color: 'rgba(231,234,243,0.92)',
    wordBreak: 'break-word',
  } as CSSProperties;
  return (
    <div className="flex justify-center overflow-hidden rounded-lg border border-[var(--as-border)] px-3 py-3">
      <div style={style}>
        <div style={line}>{TEXT.HUB_SIZE_PREVIEW_TEXT}</div>
        <div
          className="mt-2 flex justify-center"
          style={{ gap: size.gap }}
          aria-hidden="true"
        >
          {Array.from({ length: 7 }, (_, index) => (
            <span
              key={index}
              style={{
                width: size.controlSize,
                height: size.controlSize,
                borderRadius: 9,
                border: '1px solid rgba(255,255,255,0.14)',
                background:
                  'radial-gradient(circle at 32% 16%, rgba(255,255,255,0.3), transparent 42%), linear-gradient(160deg, rgba(255,255,255,0.14), rgba(255,255,255,0.035) 48%, rgba(0,0,0,0.1))',
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.34), inset 0 -1px 0 rgba(0,0,0,0.3), 0 4px 10px rgba(0,0,0,0.3)',
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function HudSizeControl({ voice, onChange }: HudSizeControlProps): JSX.Element {
  const [draft, setDraft] = useState<HudCustomSize>(() => clampHudCustomSize(voice.hudCustomSize));
  const selected = voice.hudSizePreset;

  useEffect(() => {
    setDraft(clampHudCustomSize(voice.hudCustomSize));
  }, [voice.hudCustomSize.faceWidth, voice.hudCustomSize.controlSize, voice.hudCustomSize.textSize]);

  const preview = hudSizeTokens(selected, selected === 'custom' ? draft : voice.hudCustomSize);
  const faceMin = Math.max(
    HUD_CUSTOM_LIMITS.faceWidth.min,
    7 * draft.controlSize + 6 * (draft.controlSize >= 26 ? 3 : 2) + 32
  );

  const updateDraft = (patch: Partial<HudCustomSize>): void => {
    setDraft(clampHudCustomSize({ ...draft, ...patch }));
  };

  const chooseCustom = (): void => {
    const next = clampHudCustomSize(draft);
    setDraft(next);
    onChange({ hudSizePreset: 'custom', hudCustomSize: next });
  };

  const applyCustom = (): void => {
    const next = clampHudCustomSize(draft);
    setDraft(next);
    onChange({ hudSizePreset: 'custom', hudCustomSize: next });
  };

  return (
    <div className="space-y-3 rounded-lg border border-[var(--as-border)] p-3">
      <SelectField
        id="hub-hud-size-select"
        label={TEXT.HUB_SIZE}
        value={selected}
        onChange={(value) => {
          if (value === 'custom') {
            chooseCustom();
            return;
          }
          onChange({ hudSizePreset: value as HudSizePreset });
        }}
        options={[
          ...HUD_SIZE_PRESETS.map((preset) => {
            const meta = presetCopy()[preset];
            return {
              value: preset,
              label: meta.label,
              description: meta.hint,
              preview: sizePreview(preset, 'tile'),
              triggerPreview: sizePreview(preset, 'trigger'),
            };
          }),
          {
            value: 'custom',
            label: TEXT.HUB_SIZE_CUSTOM,
            description: TEXT.HUB_SIZE_CUSTOM_HINT,
            preview: sizePreview('custom', 'tile'),
            triggerPreview: sizePreview('custom', 'trigger'),
          },
        ]}
        hint={TEXT.HUB_SIZE_HINT}
        layout="grid"
        gridColumns={2}
        hideSearch
      />

      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="font-medium opacity-80">{TEXT.HUB_SIZE_PREVIEW}</span>
        <span className="tabular-nums opacity-60">{metrics(preview)}</span>
      </div>
      <Preview size={preview} />

      {selected === 'custom' && (
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="flex items-center justify-between text-xs opacity-80">
              <span>{TEXT.HUB_SIZE_FACE}</span>
              <span className="tabular-nums opacity-70">{draft.faceWidth} px</span>
            </span>
            <input
              type="range"
              min={faceMin}
              max={HUD_CUSTOM_LIMITS.faceWidth.max}
              step={HUD_CUSTOM_LIMITS.faceWidth.step}
              aria-label={TEXT.HUB_SIZE_FACE}
              value={draft.faceWidth}
              onChange={(event) => updateDraft({ faceWidth: Number(event.target.value) })}
              className="w-full accent-[var(--as-primary)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="flex items-center justify-between text-xs opacity-80">
              <span>{TEXT.HUB_SIZE_CONTROL}</span>
              <span className="tabular-nums opacity-70">{draft.controlSize} px</span>
            </span>
            <input
              type="range"
              min={HUD_CUSTOM_LIMITS.controlSize.min}
              max={HUD_CUSTOM_LIMITS.controlSize.max}
              step={HUD_CUSTOM_LIMITS.controlSize.step}
              aria-label={TEXT.HUB_SIZE_CONTROL}
              value={draft.controlSize}
              onChange={(event) => updateDraft({ controlSize: Number(event.target.value) })}
              className="w-full accent-[var(--as-primary)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="flex items-center justify-between text-xs opacity-80">
              <span>{TEXT.HUB_SIZE_TEXT}</span>
              <span className="tabular-nums opacity-70">{draft.textSize} px</span>
            </span>
            <input
              type="range"
              min={HUD_CUSTOM_LIMITS.textSize.min}
              max={HUD_CUSTOM_LIMITS.textSize.max}
              step={HUD_CUSTOM_LIMITS.textSize.step}
              aria-label={TEXT.HUB_SIZE_TEXT}
              value={draft.textSize}
              onChange={(event) => updateDraft({ textSize: Number(event.target.value) })}
              className="w-full accent-[var(--as-primary)]"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={applyCustom}>
              {TEXT.HUB_SIZE_APPLY}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onChange({ hudSizePreset: 'comfort' })}>
              {TEXT.HUB_SIZE_RESET}
            </Button>
          </div>
          <p className="text-xs opacity-60">
            {interpolate(TEXT.HUB_SIZE_FIT, { width: faceMin })}
          </p>
        </div>
      )}

      {selected !== 'custom' && (
        <div className="flex justify-end">
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ hudSizePreset: 'comfort' })}>
            {TEXT.HUB_SIZE_RESET}
          </Button>
        </div>
      )}
    </div>
  );
}

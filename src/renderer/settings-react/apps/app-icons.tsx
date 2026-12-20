import { useState, type ReactElement } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BedDouble,
  Bike,
  Bot,
  Briefcase,
  Calendar,
  Camera,
  Car,
  Check,
  ChevronDown,
  Cloud,
  CreditCard,
  Database,
  Dog,
  Download,
  Dumbbell,
  FileText,
  Folder,
  GitBranch,
  GraduationCap,
  Hammer,
  Headphones,
  HeartPulse,
  Home,
  Image,
  Keyboard,
  Lightbulb,
  Mail,
  MapPin,
  MessageCircle,
  Monitor,
  Music,
  Notebook,
  Package,
  Palette,
  PawPrint,
  Plane,
  Plug,
  Printer,
  Server,
  Shield,
  ShoppingCart,
  Smartphone,
  Sun,
  Thermometer,
  Trees,
  Truck,
  Users,
  Utensils,
  Video,
  Wallet,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { PopoverButton } from '@neuronection/assistant-ui/popover-button';
import { TEXT } from '@shared/constants/text';
import type { ToolAppView } from '@shared/apps';

const ICON_MAP: Record<string, LucideIcon> = {
  home: Home,
  plug: Plug,
  bot: Bot,
  cloud: Cloud,
  sun: Sun,
  zap: Zap,
  monitor: Monitor,
  smartphone: Smartphone,
  keyboard: Keyboard,
  printer: Printer,
  server: Server,
  database: Database,
  folder: Folder,
  image: Image,
  music: Music,
  video: Video,
  camera: Camera,
  headphones: Headphones,
  mail: Mail,
  'message-circle': MessageCircle,
  users: Users,
  calendar: Calendar,
  'map-pin': MapPin,
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  'shopping-cart': ShoppingCart,
  'credit-card': CreditCard,
  wallet: Wallet,
  activity: Activity,
  'heart-pulse': HeartPulse,
  dumbbell: Dumbbell,
  utensils: Utensils,
  'bed-double': BedDouble,
  plane: Plane,
  car: Car,
  bike: Bike,
  wrench: Wrench,
  hammer: Hammer,
  package: Package,
  github: GitBranch,
  notebook: Notebook,
  'file-text': FileText,
  truck: Truck,
  lightbulb: Lightbulb,
  thermometer: Thermometer,
  wind: Wind,
  trees: Trees,
  'paw-print': PawPrint,
  dog: Dog,
  palette: Palette,
  download: Download,
  shield: Shield,
  check: Check,
  gitlab: GitBranch,
};

export const APP_ICON_CHOICES: readonly string[] = Object.keys(ICON_MAP);

export function appIconFor(view: ToolAppView): LucideIcon {
  return ICON_MAP[view.app.icon ?? ''] ?? Plug;
}

export function AppIcon({ view, name }: { view: ToolAppView; name: string }): ReactElement {
  const icon = ICON_MAP[view.app.icon ?? ''];
  if (icon) {
    const IconComponent = icon;
    return (
      <span
        aria-hidden
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--as-primary)]/25 to-[var(--as-primary)]/5 text-[var(--as-primary)]"
      >
        <IconComponent aria-hidden="true" className="size-5" />
      </span>
    );
  }
  return <Monogram name={name} />;
}

function Monogram({ name }: { name: string }): ReactElement {
  return (
    <span
      aria-hidden
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--as-primary)]/25 to-[var(--as-primary)]/5 text-base font-semibold text-[var(--as-primary)]"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export interface IconPickerProps {
  current: string | undefined;
  onPick: (icon: string | undefined) => void;
}

export function IconPicker({ current, onPick }: IconPickerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const CurrentIcon = ICON_MAP[current ?? ''] ?? Plug;
  return (
    <PopoverButton
      label={TEXT.APPS_ICON_PICKER_LABEL}
      open={open}
      onOpenChange={setOpen}
      align="start"
      collisionPadding={20}
      trigger={
        <>
          <CurrentIcon aria-hidden="true" className="size-4" />
          <ChevronDown aria-hidden="true" className="size-3 text-[var(--as-muted-fg)]" />
        </>
      }
      triggerClassName="h-9 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)] px-2.5 text-[var(--as-fg)] hover:bg-[var(--as-secondary)]"
      panelClassName="flex max-h-[min(21rem,calc(100vh-2.5rem))] w-72 max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden p-0"
    >
      {() => (
        <div role="group" aria-label={TEXT.APPS_ICON_PICKER_LABEL} className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-[var(--as-border)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--as-muted-fg)]">
            {TEXT.APPS_ICON_PICKER_LABEL}
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-6 gap-1.5 overflow-y-auto p-3">
            {APP_ICON_CHOICES.map((choice) => {
              const IconComponent = ICON_MAP[choice];
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={choice === current}
                  aria-label={choice}
                  title={choice}
                  onClick={() => {
                    onPick(choice === current ? undefined : choice);
                    setOpen(false);
                  }}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                    choice === current
                      ? 'border-[var(--as-primary)] bg-[var(--as-primary)]/10 text-[var(--as-primary)]'
                      : 'border-[var(--as-border)] hover:bg-[var(--as-secondary)]'
                  }`}
                >
                  <IconComponent aria-hidden="true" className="size-4" />
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center justify-end border-t border-[var(--as-border)] px-3 py-2">
            <button
              type="button"
              aria-pressed={current === undefined}
              onClick={() => {
                onPick(undefined);
                setOpen(false);
              }}
              className={`rounded-lg border px-2 py-1 text-xs ${
                current === undefined
                  ? 'border-[var(--as-primary)] bg-[var(--as-primary)]/10'
                  : 'border-[var(--as-border)] hover:bg-[var(--as-secondary)]'
              }`}
            >
              {TEXT.APPS_ICON_PICKER_CLEAR}
            </button>
          </div>
        </div>
      )}
    </PopoverButton>
  );
}

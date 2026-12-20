import type { ReactElement } from 'react';
import { ActionMenu, type ActionMenuItem } from '@neuronection/assistant-ui/menu';
import { IntegrationCard } from '@neuronection/assistant-ui/integration-card';
import { Button } from '@neuronection/assistant-ui/button';
import { PopoverButton } from '@neuronection/assistant-ui/popover-button';
import { SearchInput } from '@neuronection/assistant-ui/search-input';
import { Skeleton } from '@neuronection/assistant-ui/skeleton';
import { StatusBadge } from '@neuronection/assistant-ui/integration-atoms';
import { AppUsageCard } from '../AppUsageCard';
import { appIconFor } from '../app-icons';
import { toolAppCardView } from '../integration-views';
import { Switch } from '../../tools/shared';
import type { IntegrationExtensionGroupView, IntegrationInstanceView } from '@neuronection/assistant-ui/integration-contracts';
import type { ToolAppView } from '@shared/apps';
import { TEXT, interpolate } from '@shared/constants/text';
import {
  Activity,
  ChartColumn,
  MoreHorizontal,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { StatusFilter } from './shared';

interface AppsListSectionProps {
  needle: string;
  onNeedleChange: (value: string) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (filter: StatusFilter) => void;
  loading: boolean;
  error: string | null;
  groups: IntegrationExtensionGroupView[];
  views: ToolAppView[];
  cardTests: Record<string, string>;
  toolBudget: number;
  totalToolCount: number;
  onToolBudgetChange: (value: number) => void;
  onSaveBudget: (value: number) => Promise<void>;
  onToggleApp: (target: ToolAppView, enabled: boolean) => Promise<void>;
  onMasterToggle: (enabled: boolean) => Promise<void>;
  onConfigure: (id: string) => void;
  onRemove: (target: ToolAppView) => void;
  onTest: (target: ToolAppView) => Promise<void>;
  onAdd: () => void;
}

function statusLabel(status: IntegrationInstanceView['status']): string {
  switch (status) {
    case 'ok':
      return TEXT.APPS_HEALTH_HEALTHY;
    case 'degraded':
      return TEXT.APPS_INSTANCE_DEGRADED;
    case 'failing':
      return TEXT.APPS_HEALTH_ERROR;
    default:
      return TEXT.APPS_INSTANCE_STALE;
  }
}

function exposureLabel(view: ToolAppView): string {
  if (view.app.exposure === 'always') {
    return TEXT.APPS_EXPOSURE_ALWAYS;
  }
  if (view.app.exposure === 'deferred') {
    return TEXT.APPS_EXPOSURE_DEFERRED;
  }
  return TEXT.APPS_EXPOSURE_RELEVANCE;
}

function McpAppCard({
  view,
  instance,
  cardTest,
  onToggleApp,
  onConfigure,
  onRemove,
  onTest,
}: {
  view: ToolAppView;
  instance: IntegrationInstanceView;
  cardTest?: string;
  onToggleApp: (target: ToolAppView, enabled: boolean) => Promise<void>;
  onConfigure: (id: string) => void;
  onRemove: (target: ToolAppView) => void;
  onTest: (target: ToolAppView) => Promise<void>;
}): ReactElement {
  const status = instance.status ?? 'stale';
  const toolCount =
    view.knownTools.filter((tool) => tool.state?.enabled !== false).length ||
    view.status?.toolCount ||
    0;
  const actions: ActionMenuItem[] = [
    {
      key: 'edit',
      label: TEXT.APPS_DETAILS,
      icon: Pencil,
      onSelect: () => onConfigure(view.app.id),
    },
    {
      key: 'test',
      label: TEXT.APPS_TEST_ACTION,
      icon: Activity,
      onSelect: () => void onTest(view),
    },
    {
      key: 'remove',
      label: TEXT.APPS_REMOVE,
      icon: Trash2,
      danger: true,
      onSelect: () => onRemove(view),
    },
  ];
  return (
    <IntegrationCard
      className="h-full"
      extension={{ ...toolAppCardView(view), capabilities: [] }}
      labels={{
        openLabel: interpolate(TEXT.INTEGRATION_CARD_OPEN_ARIA, {
          name: view.app.name,
        }),
      }}
      onOpen={() => onConfigure(view.app.id)}
      icon={appIconFor(view)}
      headerActions={
        <>
          <Switch
            checked={view.app.enabled}
            onCheckedChange={(enabled) => void onToggleApp(view, enabled)}
            label={`${TEXT.APPS_ENABLE}: ${view.app.name}`}
            hideLabel
          />
          <ActionMenu
            label={interpolate(TEXT.APPS_CARD_ACTIONS_ARIA, { name: view.app.name })}
            trigger={<MoreHorizontal className="size-3.5" aria-hidden />}
            items={actions}
            align="end"
            triggerClassName="size-7"
          />
        </>
      }
    >
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={status} label={statusLabel(status)} />
          {instance.conditions?.map((condition) => (
            <span
              key={condition}
              data-testid={`integration-condition-${view.app.id}-${condition}`}
              className="rounded-full bg-[var(--as-warning)]/15 px-2 py-0.5 text-[11px] text-[var(--as-fg)]"
            >
              {condition === 'needs-config'
                ? TEXT.APPS_INSTANCE_NEEDS_CONFIG
                : TEXT.APPS_INSTANCE_NEEDS_SECRET}
            </span>
          ))}
          <span className="text-[11px] text-[var(--as-muted-fg)]">
            {interpolate(TEXT.APPS_CARD_TOOLS, { count: toolCount })}
          </span>
          <span className="text-[11px] text-[var(--as-muted-fg)]">· {exposureLabel(view)}</span>
        </div>
        {instance.consecutiveFailures ? (
          <p className="text-[11px] text-[var(--as-danger)]">
            {TEXT.APPS_INSTANCE_FAILURES}: {instance.consecutiveFailures}
          </p>
        ) : null}
        {view.app.error ? (
          <p role="alert" className="text-xs text-[var(--as-danger)]">
            {view.app.error}
          </p>
        ) : null}
        {cardTest ? (
          <p role="status" className="text-xs">
            {cardTest}
          </p>
        ) : null}
      </div>
    </IntegrationCard>
  );
}

export function AppsListSection({
  needle,
  onNeedleChange,
  statusFilter,
  onStatusFilterChange,
  loading,
  error,
  groups,
  views,
  cardTests,
  toolBudget,
  totalToolCount,
  onToolBudgetChange,
  onSaveBudget,
  onToggleApp,
  onMasterToggle,
  onConfigure,
  onRemove,
  onTest,
  onAdd,
}: AppsListSectionProps): ReactElement {
  const viewsById = new Map(views.map((view) => [view.app.id, view]));
  const cards = groups.flatMap((group) =>
    group.instances.flatMap((instance) => {
      const view = viewsById.get(instance.id) ?? viewsById.get(group.extension.id);
      return view ? [{ view, instance }] : [];
    }),
  );
  const filterOptions: StatusFilter[] = ['all', 'healthy', 'unavailable', 'error', 'disabled'];
  const filterLabel = (filter: StatusFilter): string => {
    switch (filter) {
      case 'all':
        return TEXT.APPS_FILTER_ALL;
      case 'healthy':
        return TEXT.APPS_HEALTH_HEALTHY;
      case 'unavailable':
        return TEXT.APPS_HEALTH_UNAVAILABLE;
      case 'error':
        return TEXT.APPS_HEALTH_ERROR;
      default:
        return TEXT.APPS_HEALTH_DISABLED;
    }
  };
  const toolButtonClass =
    'inline-flex h-8 items-center gap-1.5 rounded-[var(--as-radius-sm)] border border-[var(--as-border)] bg-[var(--as-surface)] px-2.5 text-xs font-medium text-[var(--as-fg)] transition-colors hover:bg-[var(--as-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--as-focus-ring)]';

  return (
    <div role="tabpanel" aria-label={TEXT.APPS_VIEW_APPS} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-52 flex-1">
          <SearchInput
            value={needle}
            onChange={onNeedleChange}
            placeholder={TEXT.APPS_SEARCH_PLACEHOLDER}
            ariaLabel={TEXT.APPS_SEARCH_PLACEHOLDER}
            clearLabel={TEXT.APPS_UNDO}
          />
        </div>
        <PopoverButton
          label={TEXT.APPS_USAGE_TITLE}
          trigger={
            <>
              <ChartColumn className="h-3.5 w-3.5" aria-hidden />
              <span>{TEXT.APPS_USAGE_TITLE}</span>
            </>
          }
          triggerClassName={toolButtonClass}
          panelClassName="w-96 max-w-[calc(100vw-1rem)]"
        >
          {() => <AppUsageCard embedded />}
        </PopoverButton>
        <PopoverButton
          label={TEXT.APPS_SETTINGS_SECTION}
          trigger={
            <>
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
              <span>{TEXT.APPS_VIEW_SETTINGS}</span>
            </>
          }
          triggerClassName={toolButtonClass}
          panelClassName="w-96 max-w-[calc(100vw-1rem)] space-y-3"
        >
          <section className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">{TEXT.APPS_MASTER_SWITCH_TITLE}</h3>
                <p className="text-xs text-[var(--as-muted-foreground)]">{TEXT.APPS_MASTER_SWITCH_HINT}</p>
              </div>
              <Switch
                checked={views.some((candidate) => candidate.app.enabled) || views.length === 0}
                onCheckedChange={(enabled) => void onMasterToggle(enabled)}
                label={TEXT.APPS_MASTER_SWITCH_TITLE}
                hideLabel
              />
            </div>
          </section>
          <section aria-label={TEXT.APPS_BUDGET_TITLE} className="space-y-2 border-t border-[var(--as-border)] pt-3">
            <h3 className="text-sm font-semibold">{TEXT.APPS_BUDGET_TITLE}</h3>
            <p className="text-xs text-[var(--as-muted-foreground)]">{TEXT.APPS_BUDGET_DESCRIPTION}</p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--as-muted)]">
              <div
                className={`h-full rounded-full ${totalToolCount > toolBudget ? 'bg-[var(--as-danger)]' : 'bg-[var(--as-primary)]'}`}
                style={{ width: `${Math.min(100, Math.round((totalToolCount / Math.max(1, toolBudget)) * 100))}%` }}
              />
            </div>
            <p role="status" className="text-xs">
              {interpolate(TEXT.APPS_BUDGET_BOUND, { count: totalToolCount })} · {TEXT.APPS_BUDGET_LABEL}: {toolBudget}
            </p>
            {totalToolCount > toolBudget && (
              <p role="alert" className="text-xs text-[var(--as-danger)]">
                {TEXT.APPS_BUDGET_OVER}
              </p>
            )}
            <label className="block text-xs" htmlFor="apps-budget-input">
              {TEXT.APPS_BUDGET_LABEL}
              <input
                id="apps-budget-input"
                type="number"
                min={1}
                max={200}
                className="mt-1 w-24 rounded-md border border-[var(--as-border)] bg-transparent px-2 py-1 text-sm"
                value={toolBudget}
                onChange={(event) => onToolBudgetChange(Number(event.target.value))}
                onBlur={() => void onSaveBudget(toolBudget)}
              />
            </label>
          </section>
          <section className="space-y-1 border-t border-[var(--as-border)] pt-3">
            <h3 className="text-sm font-semibold">{TEXT.APPS_MATCHING_HELP_TITLE}</h3>
            <p className="text-xs text-[var(--as-muted-foreground)]">{TEXT.APPS_NAV_MATCHING_HELP}</p>
          </section>
        </PopoverButton>
        <Button size="sm" onClick={onAdd}>
          <Plus className="h-4 w-4" aria-hidden />
          {TEXT.APPS_ADD_APP}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {filterOptions.map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={statusFilter === filter}
            onClick={() => onStatusFilterChange(filter)}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${
              statusFilter === filter
                ? 'border-[var(--as-primary)] bg-[var(--as-primary)]/10 font-medium'
                : 'border-[var(--as-border)] hover:bg-[var(--as-secondary)]'
            }`}
          >
            {filterLabel(filter)}
          </button>
        ))}
      </div>

      {loading ? (
        <div aria-busy="true" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-36 w-full rounded-[var(--as-radius)]" />
          ))}
          <span className="sr-only">{TEXT.APPS_LOADING}</span>
        </div>
      ) : error ? (
        <p role="alert" data-testid="integration-instances-error" className="text-sm text-[var(--as-danger)]">
          {error}
        </p>
      ) : cards.length === 0 ? (
        <p
          data-testid="integration-instances-empty"
          className="rounded-[var(--as-radius)] border border-dashed border-[var(--as-border)] px-4 py-8 text-center text-sm text-[var(--as-muted-fg)]"
        >
          {TEXT.APPS_EMPTY}
        </p>
      ) : (
        <div data-as="mcp-apps-grid" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {cards.map(({ view, instance }) => (
            <McpAppCard
              key={view.app.id}
              view={view}
              instance={instance}
              cardTest={cardTests[view.app.id]}
              onToggleApp={onToggleApp}
              onConfigure={onConfigure}
              onRemove={onRemove}
              onTest={onTest}
            />
          ))}
        </div>
      )}
    </div>
  );
}

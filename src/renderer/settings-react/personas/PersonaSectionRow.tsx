import type { JSX, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface PersonaSectionRowProps {
  id: string;
  title: string;
  summary?: string;
  expanded: boolean;
  onToggle: () => void;
  children?: ReactNode;
  className?: string;
}

export function PersonaSectionRow({
  id,
  title,
  summary,
  expanded,
  onToggle,
  children,
  className,
}: PersonaSectionRowProps): JSX.Element {
  const contentId = `${id}-content`;
  return (
    <section
      id={id}
      data-persona-section={id}
      className={[
        'min-w-0 rounded-[var(--as-radius)] border border-[var(--as-border)] bg-[var(--as-surface)]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <h2 className="m-0">
        <button
          type="button"
          aria-label={summary ? `${title}: ${summary}` : title}
          aria-expanded={expanded}
          aria-controls={contentId}
          onClick={onToggle}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onToggle();
            }
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--as-radius)] px-3 py-2.5 text-start transition-colors hover:bg-[var(--as-secondary)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--as-focus-ring)] max-sm:min-h-11 motion-reduce:transition-none"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-semibold text-[var(--as-fg)]">{title}</span>
            {summary ? (
              <span
                data-persona-section-summary=""
                className="min-w-0 truncate text-xs text-[var(--as-muted-fg)]"
              >
                {summary}
              </span>
            ) : null}
          </span>
          <ChevronRight
            aria-hidden="true"
            className={[
              'size-4 shrink-0 text-[var(--as-muted-fg)] transition-transform duration-150 motion-reduce:transition-none',
              expanded ? 'rotate-90' : 'rtl:rotate-180',
            ]
              .filter(Boolean)
              .join(' ')}
          />
        </button>
      </h2>
      <div
        id={contentId}
        hidden={!expanded}
        className="min-w-0 space-y-3 border-t border-[var(--as-border)] px-3 py-3"
      >
        {children}
      </div>
    </section>
  );
}

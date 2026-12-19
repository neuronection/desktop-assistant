import type { JSX, ReactNode } from 'react';
import type { TurnInterruptPayload, TurnStepProgress } from '@shared/turns';
import type { ApprovalCardProps } from '../ApprovalCard';
import { ApprovalCard } from '../ApprovalCard';
import { DownloadCard } from '../DownloadCard';
import { FlowCard, hasFlowTimeline } from '../FlowCard';
import type { TurnTraceSnapshot } from '../turnTraceStore';

export interface ComposerStackProps {
  variant?: 'expanded' | 'desktop';
  noticeBanner?: ReactNode;
  pendingApproval: TurnInterruptPayload | null;
  resolveApproval: ApprovalCardProps['onResolve'];
  activeDownload: TurnStepProgress | null;
  trace?: TurnTraceSnapshot;
  sending?: boolean;
  paletteNode: ReactNode;
  miniAppsSurface: ReactNode;
  composer: ReactNode;
  belowComposer?: ReactNode;
}

export function ComposerStack({
  variant = 'expanded',
  noticeBanner,
  pendingApproval,
  resolveApproval,
  activeDownload,
  trace,
  sending = false,
  paletteNode,
  miniAppsSurface,
  composer,
  belowComposer,
}: ComposerStackProps): JSX.Element {
  const hasFlow = trace !== undefined && hasFlowTimeline(trace.phase, trace.steps);
  return (
    <div
      data-no-drag
      className={variant === 'desktop' ? 'da-desktop-composer-column flex flex-col gap-2' : 'contents'}
    >
      {noticeBanner}
      {trace !== undefined && (
        <FlowCard
          phase={trace.phase}
          steps={trace.steps}
          error={trace.error}
          onCancel={sending ? () => void window.electronAPI.cancelTurn() : undefined}
          className="da-rise mb-2"
          detail={
            pendingApproval ? (
              <ApprovalCard
                variant="rich"
                requests={pendingApproval.requests}
                deadline={pendingApproval.deadline}
                onResolve={resolveApproval}
              />
            ) : activeDownload ? (
              <DownloadCard
                variant="rich"
                progress={activeDownload}
                onCancel={(id) => void window.electronAPI.cancelDownload(id)}
              />
            ) : undefined
          }
        />
      )}
      {!hasFlow && pendingApproval && (
        <ApprovalCard
          variant="rich"
          requests={pendingApproval.requests}
          deadline={pendingApproval.deadline}
          onResolve={resolveApproval}
          className="mb-2"
        />
      )}
      {!hasFlow && !pendingApproval && activeDownload && (
        <DownloadCard
          variant="rich"
          progress={activeDownload}
          onCancel={(id) => void window.electronAPI.cancelDownload(id)}
          className="mb-2"
        />
      )}
      {paletteNode}
      {miniAppsSurface}
      {composer}
      {belowComposer}
    </div>
  );
}

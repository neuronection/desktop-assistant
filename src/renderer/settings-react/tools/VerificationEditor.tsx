import { type JSX } from 'react';
import { Combobox } from '@neuronection/assistant-ui/combobox';
import { Plus, X } from 'lucide-react';
import type { ToolParameterInfo, ToolRiskClass, ToolVerificationCondition, ToolVerificationMode, ToolVerificationSettings } from '@shared/turns';
import { TEXT, interpolate } from '@shared/constants/text';
import { SelectField } from '../tabs/fields';

function operators(): { value: ToolVerificationCondition['operator']; label: string }[] {
  return [
    { value: 'present', label: TEXT.TOOLS_OPERATOR_PRESENT },
    { value: 'absent', label: TEXT.TOOLS_OPERATOR_ABSENT },
    { value: 'equals', label: TEXT.TOOLS_OPERATOR_EQUALS },
    { value: 'not_equals', label: TEXT.TOOLS_OPERATOR_NOT_EQUALS },
    { value: 'contains', label: TEXT.TOOLS_OPERATOR_CONTAINS },
    { value: 'gt', label: TEXT.TOOLS_OPERATOR_GT },
    { value: 'lt', label: TEXT.TOOLS_OPERATOR_LT },
    { value: 'matches', label: TEXT.TOOLS_OPERATOR_MATCHES },
  ];
}

const VALUE_OPERATORS = new Set<ToolVerificationCondition['operator']>(['equals', 'not_equals', 'contains', 'gt', 'lt', 'matches']);

export interface VerificationEditorProps {
  risk: ToolRiskClass;
  value: ToolVerificationSettings;
  onChange: (next: ToolVerificationSettings) => void;
  parameters: ToolParameterInfo[];
  /** Unique per tool — radio group name + accessible group label. */
  toolName: string;
}

interface ModeOption {
  mode: ToolVerificationMode;
  label: string;
  hint: string;
  lockedForDestructive: boolean;
}

function modeOptions(): ModeOption[] {
  return [
    { mode: 'standard', label: TEXT.TOOLS_VERIFICATION_STANDARD, hint: TEXT.TOOLS_VERIFICATION_STANDARD_HINT, lockedForDestructive: false },
    { mode: 'always_ask', label: TEXT.TOOLS_VERIFICATION_ALWAYS_ASK, hint: TEXT.TOOLS_VERIFICATION_ALWAYS_ASK_HINT, lockedForDestructive: false },
    { mode: 'conditions', label: TEXT.TOOLS_VERIFICATION_CONDITIONS, hint: TEXT.TOOLS_VERIFICATION_CONDITIONS_HINT, lockedForDestructive: true },
    { mode: 'never', label: TEXT.TOOLS_VERIFICATION_NEVER, hint: TEXT.TOOLS_VERIFICATION_NEVER_HINT, lockedForDestructive: true },
  ];
}

export function VerificationEditor({ risk, value, onChange, parameters, toolName }: VerificationEditorProps): JSX.Element {
  const destructive = risk === 'destructive';
  const setMode = (mode: ToolVerificationMode): void => {
    if (mode === 'conditions') {
      onChange({ mode, conditions: value.conditions?.length ? value.conditions : [{ param: parameters[0]?.name ?? '', operator: 'present' }] });
      return;
    }
    onChange({ mode });
  };
  const updateCondition = (index: number, patch: Partial<ToolVerificationCondition>): void => {
    onChange({ mode: 'conditions', conditions: (value.conditions ?? []).map((condition, i) => (i === index ? { ...condition, ...patch } : condition)) });
  };
  const removeCondition = (index: number): void => {
    const next = (value.conditions ?? []).filter((_, i) => i !== index);
    onChange({ mode: 'conditions', conditions: next });
  };
  const addCondition = (): void => {
    onChange({ mode: 'conditions', conditions: [...(value.conditions ?? []), { param: parameters[0]?.name ?? '', operator: 'present' }] });
  };

  return (
    <div className="space-y-2">
      <SelectField
        id={`${toolName}-verification-mode`}
        label={TEXT.TOOLS_VERIFICATION_TITLE}
        ariaLabel={interpolate(TEXT.TOOLS_VERIFICATION_MODE_GROUP_ARIA, { name: toolName })}
        value={value.mode}
        onChange={(next) => setMode(next as ToolVerificationMode)}
        options={modeOptions().map((option) => {
          const disabled = destructive && option.lockedForDestructive;
          return {
            value: option.mode,
            label: option.label,
            description: disabled ? TEXT.TOOLS_VERIFICATION_DESTRUCTIVE_LOCKED : option.hint,
            disabled,
          };
        })}
        hint={TEXT.TOOLS_VERIFICATION_HINT}
        hideSearch
      />

      {value.mode === 'conditions' && (
        <div className="space-y-1.5 rounded-lg border border-[var(--as-border)] bg-[var(--as-muted)]/40 p-2.5">
          <p className="text-xs font-medium">{TEXT.TOOLS_CONDITION_MATCH_ANY}</p>
          {(value.conditions ?? []).map((condition, index) => (
            <div key={index} className="flex items-center gap-1.5">
              <Combobox
                hideLabel
                label={interpolate(TEXT.TOOLS_CONDITION_PARAM_ARIA, { index: index + 1 })}
                className="w-36 min-w-0"
                value={condition.param}
                onChange={(value) => updateCondition(index, { param: value })}
                options={
                  parameters.length === 0 && !condition.param
                    ? [{ value: '', label: '—' }]
                    : [
                        ...parameters.map((parameter) => ({ value: parameter.name, label: parameter.name })),
                        ...(condition.param && !parameters.some((parameter) => parameter.name === condition.param)
                          ? [{ value: condition.param, label: condition.param }]
                          : []),
                      ]
                }
              />
              <Combobox
                hideLabel
                label={interpolate(TEXT.TOOLS_CONDITION_OPERATOR_ARIA, { index: index + 1 })}
                className="w-32 min-w-0"
                value={condition.operator}
                onChange={(value) => updateCondition(index, { operator: value as ToolVerificationCondition['operator'] })}
                options={operators()}
              />
              {VALUE_OPERATORS.has(condition.operator) && (
                <input
                  type="text"
                  aria-label={interpolate(TEXT.TOOLS_CONDITION_VALUE_ARIA, { index: index + 1 })}
                  className="min-w-0 flex-1 rounded-md border border-[var(--as-border)] bg-[var(--as-input)] px-1.5 py-1 font-mono text-xs"
                  value={condition.value ?? ''}
                  onChange={(e) => updateCondition(index, { value: e.target.value })}
                />
              )}
              <button
                type="button"
                aria-label={interpolate(TEXT.TOOLS_CONDITION_REMOVE_ARIA, { index: index + 1 })}
                className="shrink-0 rounded p-1 opacity-60 hover:opacity-100"
                onClick={() => removeCondition(index)}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="flex items-center gap-1 rounded-md border border-dashed border-[var(--as-border)] px-2 py-1 text-xs opacity-70 hover:opacity-100"
            onClick={addCondition}
          >
            <Plus className="h-3 w-3" aria-hidden />
            {TEXT.TOOLS_CONDITION_ADD}
          </button>
        </div>
      )}
    </div>
  );
}

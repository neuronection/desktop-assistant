import { useId, useMemo, useState, type JSX } from 'react';
import { Combobox, type ComboboxOption } from '@neuronection/assistant-ui/combobox';
import type { ModelPickerProvider } from '@neuronection/assistant-ui/model-picker';
import { filterModelProviders, modelPickerLabels } from './modelOptions';

export interface ModelComboboxProps {
  providers: ModelPickerProvider[];
  value: string | null;
  onChange: (modelId: string | null) => void;
  className?: string;
}

/**
 * Searchable provider → model combobox for desktop and expanded surfaces.
 * Uses the library Combobox + the same provider projection, fuzzy filter and
 * localized labels as the compact launcher chooser so all three surfaces
 * match by model OR provider name.
 */
export function ModelCombobox({
  providers,
  value,
  onChange,
  className,
}: ModelComboboxProps): JSX.Element {
  const labels = modelPickerLabels();
  const nullSentinel = useId();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => filterModelProviders(providers, query), [providers, query]);
  const hasAnyModels = useMemo(
    () => providers.some((provider) => provider.models.length > 0),
    [providers]
  );
  const options = useMemo<ComboboxOption[]>(() => {
    const rows: ComboboxOption[] = [];
    if (!query.trim()) {
      rows.push({ value: nullSentinel, label: labels.placeholder });
    }
    for (const provider of filtered) {
      for (const model of provider.models) {
        rows.push({ value: model.id, label: model.name, group: provider.name });
      }
    }
    return rows;
  }, [filtered, nullSentinel, labels.placeholder, query]);

  return (
    <Combobox
      options={options}
      value={value ?? nullSentinel}
      onChange={(next: string) => onChange(next === nullSentinel ? null : next)}
      onSearchChange={setQuery}
      onOpenChange={(open) => {
        if (!open) {
          setQuery('');
        }
      }}
      placeholder={labels.placeholder}
      searchPlaceholder={labels.searchPlaceholder}
      searchLabel={labels.searchLabel}
      emptyLabel={hasAnyModels ? labels.emptyLabel : labels.emptyListLabel}
      label={labels.label}
      hideLabel={true}
      className={className}
    />
  );
}

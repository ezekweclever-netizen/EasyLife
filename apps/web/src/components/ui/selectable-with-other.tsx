"use client";

import React, { useEffect, useMemo, useState } from "react";

export const OTHER_OPTION_VALUE = "__other__";

export type SelectableOptionInput =
  | string
  | {
      value: string;
      label: string;
      disabled?: boolean;
    };

export interface NormalizedSelectableOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectableWithOtherProps {
  id?: string;
  name?: string;
  options: ReadonlyArray<SelectableOptionInput>;
  /** Controlled mode: current resolved value (predefined or custom string). */
  value?: string;
  /** Uncontrolled / FormData mode: initial value. */
  defaultValue?: string;
  /** Called with the resolved value (predefined option value or user's typed custom value). */
  onChange?: (nextValue: string) => void;
  /** Optional leading empty option (e.g. "Select a city..."). */
  emptyOptionLabel?: string;
  /** Label shown for the custom-entry option in the dropdown. */
  otherLabel?: string;
  /** Placeholder text for the custom text input when "Other" is selected. */
  customPlaceholder?: string;
  /** Accessible label for the custom text input. */
  customAriaLabel?: string;
  /** Input type for the custom text input (default: "text"). */
  customInputType?: "text" | "number";
  /** Maximum characters for the custom input (default: 100). */
  customMaxLength?: number;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  wrapperClassName?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  /**
   * When true (for example UUID foreign-key category selectors), the dropdown keeps
   * its own `value` and emits `"__other__"` when custom mode is active, while
   * `customValue` / `onCustomValueChange` manage the companion custom text input.
   */
  separateCustomState?: boolean;
  customValue?: string;
  onCustomValueChange?: (nextCustom: string) => void;
  customName?: string;
}

function normalizeOptions(
  raw: ReadonlyArray<SelectableOptionInput>
): NormalizedSelectableOption[] {
  return raw.map((item) =>
    typeof item === "string"
      ? { value: item, label: item }
      : { value: item.value, label: item.label, disabled: item.disabled }
  );
}

/**
 * Reusable dropdown with built-in "Other (Enter your own)" custom text entry.
 *
 * - Supports both controlled (`value` + `onChange`) and native FormData (`name` + `defaultValue`) forms.
 * - Automatically detects existing saved custom values when editing records.
 * - Preserves all predefined options unchanged and works seamlessly across desktop and mobile.
 */
export function SelectableWithOther({
  id,
  name,
  options,
  value,
  defaultValue = "",
  onChange,
  emptyOptionLabel,
  otherLabel = "Other (Enter your own)",
  customPlaceholder = "Enter your custom value...",
  customAriaLabel,
  customInputType = "text",
  customMaxLength = 100,
  required,
  disabled,
  className = "",
  inputClassName,
  wrapperClassName = "",
  ariaInvalid,
  ariaDescribedBy,
  ariaLabel,
  separateCustomState = false,
  customValue,
  onCustomValueChange,
  customName,
}: SelectableWithOtherProps) {
  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const optionValues = useMemo(
    () => new Set(normalized.map((o) => o.value)),
    [normalized]
  );

  const isControlled = value !== undefined;

  // Determine initial mode & value
  const initialRaw = isControlled ? value : defaultValue;
  const initialIsCustom =
    separateCustomState
      ? initialRaw === OTHER_OPTION_VALUE
      : Boolean(initialRaw) && !optionValues.has(initialRaw);

  const [isCustomMode, setIsCustomMode] = useState<boolean>(initialIsCustom);
  const [internalSelectValue, setInternalSelectValue] = useState<string>(
    initialIsCustom ? OTHER_OPTION_VALUE : initialRaw
  );
  const [internalCustomText, setInternalCustomText] = useState<string>(
    separateCustomState
      ? customValue ?? ""
      : initialIsCustom
      ? initialRaw
      : ""
  );

  // Synchronize when controlled `value` changes externally (e.g. loading saved record or city reset)
  useEffect(() => {
    if (!isControlled) return;
    if (separateCustomState) {
      setIsCustomMode(value === OTHER_OPTION_VALUE);
      setInternalSelectValue(value);
      return;
    }
    if (value === "") {
      if (!isCustomMode) {
        setInternalSelectValue("");
      }
      return;
    }
    if (optionValues.has(value)) {
      setIsCustomMode(false);
      setInternalSelectValue(value);
      setInternalCustomText("");
    } else {
      setIsCustomMode(true);
      setInternalSelectValue(OTHER_OPTION_VALUE);
      setInternalCustomText(value);
    }
  }, [isControlled, value, optionValues, separateCustomState, isCustomMode]);

  const activeCustomText =
    separateCustomState && customValue !== undefined
      ? customValue
      : internalCustomText;

  const selectDisplayValue = isCustomMode
    ? OTHER_OPTION_VALUE
    : isControlled
    ? optionValues.has(value) || value === ""
      ? value
      : OTHER_OPTION_VALUE
    : internalSelectValue;

  const resolvedSubmittedValue = isCustomMode
    ? activeCustomText.trim()
    : selectDisplayValue;

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value;
    if (next === OTHER_OPTION_VALUE) {
      setIsCustomMode(true);
      setInternalSelectValue(OTHER_OPTION_VALUE);
      if (separateCustomState) {
        onChange?.(OTHER_OPTION_VALUE);
      } else {
        onChange?.(internalCustomText);
      }
    } else {
      setIsCustomMode(false);
      setInternalSelectValue(next);
      setInternalCustomText("");
      if (separateCustomState) {
        onCustomValueChange?.("");
      }
      onChange?.(next);
    }
  };

  const handleCustomInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    setInternalCustomText(nextText);
    if (separateCustomState) {
      onCustomValueChange?.(nextText);
    } else {
      onChange?.(nextText);
    }
  };

  const resolvedInputClass =
    inputClassName ||
    `${className} mt-2`.trim() ||
    "mt-2 w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]";

  return (
    <div className={`w-full ${wrapperClassName}`.trim()}>
      {/* In FormData mode, emit the resolved string value under `name` */}
      {name && !separateCustomState && (
        <input type="hidden" name={name} value={resolvedSubmittedValue} />
      )}

      <select
        id={id}
        name={separateCustomState ? name : undefined}
        value={selectDisplayValue}
        onChange={handleSelectChange}
        required={required && !isCustomMode}
        disabled={disabled}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        aria-label={ariaLabel}
        className={className}
      >
        {emptyOptionLabel !== undefined && (
          <option value="">{emptyOptionLabel}</option>
        )}
        {normalized.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
        <option value={OTHER_OPTION_VALUE}>{otherLabel}</option>
      </select>

      {isCustomMode && (
        <input
          id={id ? `${id}-custom` : undefined}
          name={separateCustomState ? customName : undefined}
          type={customInputType}
          value={activeCustomText}
          onChange={handleCustomInputChange}
          placeholder={customPlaceholder}
          aria-label={customAriaLabel || customPlaceholder}
          maxLength={customMaxLength}
          required={required}
          disabled={disabled}
          className={resolvedInputClass}
          autoComplete="off"
        />
      )}
    </div>
  );
}

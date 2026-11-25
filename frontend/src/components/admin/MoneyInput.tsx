import { useEffect, useId, useState } from 'react';

/** Dollars in the box, integer cents in state. Rejects anything that isn't a valid price. */
export function MoneyInput({
  label,
  cents,
  onChange,
  error,
  compact,
}: {
  label: string;
  cents: number;
  onChange: (cents: number) => void;
  error?: string;
  compact?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState((cents / 100).toFixed(2));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (Math.round(parseFloat(text) * 100) !== cents) setText((cents / 100).toFixed(2));
  }, [cents]); // eslint-disable-line react-hooks/exhaustive-deps
  const input = (
    <input
      id={id}
      inputMode="decimal"
      aria-label={compact ? label : undefined}
      value={text}
      style={compact ? { width: 100 } : undefined}
      onChange={(e) => {
        setText(e.target.value);
        const ok = /^\d{1,5}(\.\d{0,2})?$/.test(e.target.value.trim());
        setBad(!ok);
        if (ok) onChange(Math.round(parseFloat(e.target.value) * 100));
      }}
      onBlur={() => !bad && setText((cents / 100).toFixed(2))}
    />
  );
  if (compact) return input;
  return (
    <div className="field">
      <label htmlFor={id}>{label} ($)</label>
      {input}
      {(bad || error) && <span className="err">{bad ? 'Enter a price like 12.50' : error}</span>}
    </div>
  );
}

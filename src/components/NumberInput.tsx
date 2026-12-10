import { useEffect, useState } from "react";

/**
 * A whole-number box the stitcher can clear and retype freely (Delaney,
 * 10 Dec 2026: clearing a box put a 1 back in, so typing 5 gave 15). What is
 * typed is kept as typed; the value is checked against min/max only when the
 * box is left or Enter is pressed. A valid number is passed on as it is typed.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  className,
  ...rest
}: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max?: number;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "min" | "max" | "type">) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft((d) => (Number(d) === value ? d : String(value)));
  }, [value]);
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(max, n));
  const commit = () => {
    const n = parseInt(draft, 10);
    const v = Number.isNaN(n) ? value : clamp(n);
    setDraft(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9]/g, "");
        setDraft(t);
        const n = parseInt(t, 10);
        if (!Number.isNaN(n) && n >= min && (max === undefined || n <= max)) onChange(n);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className={className}
    />
  );
}

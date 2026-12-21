// Canvas sizes are kept in inches throughout the app (stitch counts, the
// chart engine and printing all work in inches). This shows and accepts them
// in inches or centimetres.
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

export type SizeUnit = "in" | "cm";
const CM = 2.54;

/** "8.0in" or "20.3cm". */
export function formatLength(inches: number, unit: SizeUnit, dp = 1): string {
  return unit === "cm" ? `${(inches * CM).toFixed(dp)}cm` : `${inches.toFixed(dp)}in`;
}

/** "Finished Width (inches)" -> "Finished Width (cm)". */
export function unitLabel(label: string, unit: SizeUnit): string {
  return unit === "cm" ? label.replace("(inches)", "(cm)") : label;
}

function toShown(inches: string, unit: SizeUnit): string {
  if (inches.trim() === "") return inches;
  const v = parseFloat(inches);
  if (!Number.isFinite(v)) return "";
  return unit === "cm" ? String(Math.round(v * CM * 10) / 10) : String(Math.round(v * 100) / 100);
}

export function LengthInput({
  id,
  unit,
  inches,
  onInches,
  placeholder,
}: {
  id: string;
  unit: SizeUnit;
  inches: string;
  onInches: (inches: string) => void;
  placeholder?: string;
}) {
  // What the person typed, so converting back and forth never rewrites the
  // box while they type.
  const [text, setText] = useState(() => toShown(inches, unit));
  useEffect(() => {
    const typed = parseFloat(text);
    const typedIn = unit === "cm" ? typed / CM : typed;
    const v = parseFloat(inches);
    const same = (inches.trim() === "" && text.trim() === "") || (Number.isFinite(v) && Number.isFinite(typedIn) && Math.abs(v - typedIn) < 0.005);
    if (!same) setText(toShown(inches, unit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inches]);
  useEffect(() => {
    setText(toShown(inches, unit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit]);
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      min={0}
      step={unit === "cm" ? 0.5 : 0.1}
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (t.trim() === "") return onInches("");
        const v = parseFloat(t);
        if (!Number.isFinite(v)) return;
        onInches(unit === "cm" ? String(Math.round((v / CM) * 10000) / 10000) : t);
      }}
      placeholder={placeholder}
      className="bg-secondary/40"
    />
  );
}

import { SHIRT_NUMBER } from '../../shared/numbers.ts';

/**
 * A shirt-number box: one or two digits, so 0 and 00 are both allowed (and differ). Anything but digits is dropped
 * as you type; `taken` lists the numbers other players of the team already wear, so a clash shows straight away.
 */
export function NumberInput({ value, onChange, taken = [], label = 'Shirt number', className = '' }: {
  value: string; onChange: (v: string) => void; taken?: string[]; label?: string; className?: string;
}) {
  const problem = !value ? 'Needs a number' : !SHIRT_NUMBER.test(value) ? '1–2 digits' : taken.includes(value) ? 'Taken' : '';
  return (
    <span className={`number-input ${className}`.trim()}>
      <input className="num" inputMode="numeric" pattern="[0-9]*" maxLength={2} aria-label={label} aria-invalid={!!problem}
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 2))} />
      {problem && <small className="number-problem" role="status">{problem}</small>}
    </span>
  );
}

/** Whether a set of shirt numbers can be saved: each one or two digits, none twice. */
export function numbersOk(numbers: string[]) {
  return numbers.every((n, i) => SHIRT_NUMBER.test(n) && numbers.indexOf(n) === i);
}

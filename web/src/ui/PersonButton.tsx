export interface PersonButtonProps {
  name: string;
  chosen: boolean;
  onPick: () => void;
}
/** Who is working, over the `PinPad`. On `--ink`, in a `<div className="mh-people">`. */
export function PersonButton({ name, chosen, onPick }: PersonButtonProps) {
  return (
    <button type="button" className="mh-person" aria-pressed={chosen} onClick={onPick}>
      {name}
    </button>
  );
}

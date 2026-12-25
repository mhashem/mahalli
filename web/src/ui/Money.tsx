/**
 * An amount among Arabic words. `bdi` keeps `$` and the digits in their own order whatever stands before them.
 * Give it text that is ready: `usd()`, `lbp()` or `cash()` of `domain/money`.
 */
export function Money({ children }: { children: string }) {
  return <bdi className="mh-money">{children}</bdi>;
}

/** An amount and, smaller under it, the same in the other currency. */
export function TwoPrices({ children, other }: { children: string; other: string }) {
  return (
    <span className="mh-two">
      <Money>{children}</Money>
      <small className="mh-two__other">
        <Money>{other}</Money>
      </small>
    </span>
  );
}

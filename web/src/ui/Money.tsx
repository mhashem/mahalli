/**
 * An amount among Arabic words. `bdi` keeps `$` and the digits in their own order whatever stands before them.
 * Give it text that is ready: `usd()`, `lbp()` or `cash()` of `domain/money`.
 */
export function Money({ children }: { children: string }) {
  return <bdi className="mh-money">{children}</bdi>;
}

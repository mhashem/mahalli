const MANY = 8;

/** An index of a list that never changes, kept for as long as the list is. */
const indexes = new WeakMap<object, Map<string, number>>();
function indexOf<T>(list: readonly T[], key: (x: T) => string): Map<string, number> {
  const known = indexes.get(list);
  if (known) return known;
  const made = new Map(list.map((x, i) => [key(x), i]));
  indexes.set(list, made);
  return made;
}

/**
 * A copy of a list, to look up and change by key; the order is a Map's. It makes an index only when many
 * look-ups come: one more sale on a year of them would otherwise pay for an index of the whole year.
 */
export class Keyed<T> {
  private readonly rows: (T | undefined)[];
  private readonly start: readonly T[];
  private readonly key: (x: T) => string;
  private readonly added = new Map<string, number>();
  private looks = 0;

  constructor(list: readonly T[], key: (x: T) => string) {
    this.rows = [...list];
    this.start = list;
    this.key = key;
  }

  /** Where it is, or -1. */
  private at(id: string): number {
    const added = this.added.get(id);
    if (added !== undefined) return added;
    const many = ++this.looks > MANY;
    const i = many
      ? (indexOf(this.start, this.key).get(id) ?? -1)
      : this.start.findIndex((x) => this.key(x) === id);
    return this.rows[i] === undefined ? -1 : i; // it may have been deleted
  }

  get(id: string): T | undefined {
    return this.rows[this.at(id)];
  }

  /** In place of the one with the same key, or at the end. */
  set(x: T): void {
    const id = this.key(x);
    const i = this.at(id);
    if (i >= 0) this.rows[i] = x;
    else this.added.set(id, this.rows.push(x) - 1);
  }

  delete(id: string): void {
    const i = this.at(id);
    if (i < 0) return;
    this.rows[i] = undefined;
    this.added.delete(id);
  }

  list(): T[] {
    return this.rows.filter((x) => x !== undefined);
  }
}

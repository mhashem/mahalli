const MANY = 8;

/**
 * A copy of a list, to look up and change by key; the order is a Map's. It makes an index only when many
 * look-ups come: one more sale on a year of them would otherwise pay for an index of the whole year.
 */
export class Keyed<T> {
  private readonly rows: (T | undefined)[];
  private readonly key: (x: T) => string;
  private index: Map<string, number> | null = null;
  private looks = 0;

  constructor(list: readonly T[], key: (x: T) => string) {
    this.rows = [...list];
    this.key = key;
  }

  private at(id: string): number {
    if (!this.index && ++this.looks > MANY) this.index = this.indexed();
    if (this.index) return this.index.get(id) ?? -1;
    return this.rows.findIndex((x) => x !== undefined && this.key(x) === id);
  }

  private indexed(): Map<string, number> {
    const index = new Map<string, number>();
    this.rows.forEach((x, i) => {
      if (x !== undefined) index.set(this.key(x), i);
    });
    return index;
  }

  get(id: string): T | undefined {
    return this.rows[this.at(id)];
  }

  /** In place of the one with the same key, or at the end. */
  set(x: T): void {
    const id = this.key(x);
    const i = this.at(id);
    if (i >= 0) {
      this.rows[i] = x;
      return;
    }
    this.rows.push(x);
    this.index?.set(id, this.rows.length - 1);
  }

  delete(id: string): void {
    const i = this.at(id);
    if (i < 0) return;
    this.rows[i] = undefined;
    this.index?.delete(id);
  }

  list(): T[] {
    return this.rows.filter((x) => x !== undefined);
  }
}

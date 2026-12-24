import type { Cents, Lira } from './money.ts';

export type Pay = 'usd' | 'lbp' | 'card' | 'debt';
export type Role = 'owner' | 'manager' | 'cashier';
export type Category = 'bakery' | 'dairy' | 'drinks' | 'food' | 'clean' | 'other';

/** What people edit about an item. How many are left is counted from events, so an edit never overwrites a sale. */
export interface ItemInfo {
  id: string;
  name: string;
  cat: Category;
  price: Cents;
  cost: Cents;
  min: number;
  barcode: string;
}
export interface Item extends ItemInfo {
  /** null: never counted, so never blocked */
  stock: number | null;
}
export interface Line {
  itemId: string;
  name: string;
  qty: number;
  price: Cents;
  cost: Cents;
}
/** Who may work on this device. Owned by the server and sent down with every pull. */
export interface User {
  id: string;
  name: string;
  role: Role;
  pinSalt: string;
  pinHash: string;
}
export interface Options {
  print: boolean;
  cashierDiscount: boolean;
  blindCount: boolean;
}

/**
 * Everything that happens in the shop is one of these, and none is ever edited or deleted.
 * The state is their sum; the server gets the same list, and an id seen twice counts once.
 */
export type Body =
  | { type: 'branchOpened'; name: string; rate: number; openU: Cents; openL: Lira }
  | { type: 'rateSet'; rate: number }
  | { type: 'optionsSet'; options: Options }
  | { type: 'itemSaved'; item: ItemInfo }
  | { type: 'itemRemoved'; itemId: string }
  | { type: 'stockCounted'; itemId: string; qty: number }
  | { type: 'stockReceived'; itemId: string; qty: number }
  | { type: 'customerSaved'; customerId: string; name: string }
  | {
      type: 'sold';
      saleId: string;
      no: number;
      lines: Line[];
      discount: number;
      total: Cents;
      rate: number;
      pay: Pay;
      customerId: string | null;
      paidU: Cents;
      paidL: Lira;
      backU: Cents;
      backL: Lira;
    }
  | { type: 'refunded'; saleId: string }
  | { type: 'debtPaid'; customerId: string; amount: Cents }
  | { type: 'spent'; kind: string; amount: Cents }
  | { type: 'supplierBilled'; name: string; amount: Cents }
  | { type: 'supplierPaid'; name: string; amount: Cents }
  | { type: 'shiftClosed'; countedU: Cents; countedL: Lira }
  | { type: 'undone'; eventId: string };

/** `id` is made on the device, so sending twice is safe. `by` is the user's id; names come from the directory. */
export type ShopEvent = Body & { id: string; at: number; by: string };

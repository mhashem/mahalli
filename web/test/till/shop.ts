import type { Body, ShopEvent } from '../../src/domain/events.ts';

/** PIN 1234 with the salt 0..15, worked out with another program (Python's hashlib). */
export const RANA = {
  id: 'u-rana',
  name: 'رنا',
  role: 'cashier' as const,
  pinSalt: 'AAECAwQFBgcICQoLDA0ODw==',
  pinHash: 'lC7thYbwSqjMSxRTfrArtgG2cXSbb5XAei0iYfg+dac=',
};
export const OPENED: ShopEvent = {
  type: 'branchOpened',
  id: 'opened',
  at: 1,
  by: 'u-owner',
  name: 'محل',
  rate: 89500,
  openU: 10000,
  openL: 0,
};
export const breadSaved: Extract<Body, { type: 'itemSaved' }> = {
  type: 'itemSaved',
  item: { id: 'bread', name: 'خبز', cat: 'bakery', price: 75, cost: 60, min: 5, barcode: '' },
};
let made = 0;
export const saleOf = (qty = 1, saleId = `sale-${++made}`): Extract<Body, { type: 'sold' }> => ({
  type: 'sold',
  saleId,
  no: 1, // the till gives the real one
  lines: [{ itemId: 'bread', name: 'خبز', qty, price: 75, cost: 60 }],
  discount: 0,
  total: qty * 75,
  rate: 89500,
  pay: 'usd',
  customerId: null,
  paidU: qty * 75,
  paidL: 0,
  backU: 0,
  backL: 0,
});

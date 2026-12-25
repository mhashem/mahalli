/** Paths from the design: 24 by 24, stroked, never filled. */
export const PATHS = {
  sell: 'M4 5h2l2 10h10l2-7H7M9 19.5h.01M17 19.5h.01',
  invoices: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  stock: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',
  debts: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM9 4v16M12 9h4M12 13h4',
  expenses: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  drawer: 'M3 10h18v9H3zM6 10V5h12v5M10 14.5h4',
  reports: 'M4 20h16M7 16v-5M12 16V6M17 16V9',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  more: 'M4.2 12a.8.8 0 1 0 1.6 0 .8.8 0 1 0-1.6 0M11.2 12a.8.8 0 1 0 1.6 0 .8.8 0 1 0-1.6 0M18.2 12a.8.8 0 1 0 1.6 0 .8.8 0 1 0-1.6 0',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  barcode: 'M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M11 8v8M14 8v8M17 8v8',
  erase: 'M9 5h11v14H9l-6-7zM12 9.5l5 5M17 9.5l-5 5',
  plus: 'M12 5v14M5 12h14',
  shop: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M9 20v-6h6v6',
  greens: 'M12 8c-4-2-7 1-7 5s3 8 5 8c1 0 1-.6 2-.6s1 .6 2 .6c2 0 5-4 5-8s-3-7-7-5zM12 8c0-2 1-4 3-5',
  meat: 'M14 4a6 6 0 0 1 3 10c-3 3-8 2-10 4s-4 1-4-1 2-2 3-4 0-6 3-8a7 7 0 0 1 5-1zM14 8a1.5 1.5 0 1 0 .1 0',
  bakery: 'M4 12a8 5 0 0 1 16 0v6H4zM8 11v3M12 10v4M16 11v3',
  clothes: 'M8 4L3 8l2.5 3L7 10v10h10V10l1.5 1L21 8l-5-4a4 4 0 0 1-8 0z',
  spark: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 .1 0',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  people:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  /** To the next page: to the left, as Arabic is read */
  forward: 'M14.5 5.5L8 12l6.5 6.5',
  person: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0',
} as const;
export type IconName = keyof typeof PATHS;

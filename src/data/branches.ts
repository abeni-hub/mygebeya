import type { Branch, StockMovement, StockTransfer } from '@/types';

export const BRANCHES: Branch[] = [
  { id: 'BR-01', name: 'Main Shop', area: 'Bole Michael, Addis Ababa', phone: '+251 911 100 100', staffName: 'Kidus Haile', active: true, createdAt: '2026-01-10' },
  { id: 'BR-02', name: 'Bole Branch', area: 'Bole Medhanialem, Addis Ababa', phone: '+251 911 200 200', staffName: 'Rediet Assefa', active: true, createdAt: '2026-04-18' },
  { id: 'BR-03', name: 'Merkato Branch', area: 'Merkato, Addis Ababa', phone: '+251 911 300 300', staffName: 'Yonas Kebede', active: true, createdAt: '2026-08-02' },
];

export const STOCK_MOVEMENTS: StockMovement[] = [
  { id: 'SM-9001', productId: 'PRD-101', kind: 'arrival', branchId: 'BR-02', quantity: 2, unitPriceAtArrival: 4000, recordedBy: 'Abdi StockOp', note: 'Weekly Fossil delivery', createdAt: '2026-12-13T09:10:00' },
  { id: 'SM-9002', productId: 'PRD-005', kind: 'arrival', branchId: 'BR-01', quantity: 6, unitPriceAtArrival: 2100, recordedBy: 'Abdi StockOp', note: 'Restock of fast seller', createdAt: '2026-12-13T08:40:00' },
  { id: 'SM-9003', productId: 'PRD-006', kind: 'arrival', branchId: 'BR-03', quantity: 6, unitPriceAtArrival: 1450, recordedBy: 'Abdi StockOp', note: 'Perfume carton', createdAt: '2026-12-12T16:20:00' },
  { id: 'SM-9004', productId: 'PRD-105', kind: 'transfer-out', branchId: 'BR-01', quantity: -1, recordedBy: 'Kidus Haile', note: 'TR-501 — sent to Merkato', createdAt: '2026-12-12T11:00:00' },
  { id: 'SM-9005', productId: 'PRD-105', kind: 'transfer-in', branchId: 'BR-03', quantity: 1, recordedBy: 'Yonas Kebede', note: 'TR-501 — received from Main Shop', createdAt: '2026-12-12T15:30:00' },
  { id: 'SM-9006', productId: 'PRD-001', kind: 'sale', branchId: 'BR-02', quantity: -1, recordedBy: 'Rediet Assefa', note: 'Sale SL-1041', createdAt: '2026-12-07T09:12:00' },
  { id: 'SM-9007', productId: 'PRD-011', kind: 'sale', branchId: 'BR-01', quantity: -4, recordedBy: 'Abdi StockOp', note: 'Sale SL-1043', createdAt: '2026-12-06T15:40:00' },
  { id: 'SM-9008', productId: 'PRD-002', kind: 'arrival', branchId: 'BR-02', quantity: 3, unitPriceAtArrival: 3100, recordedBy: 'Abdi StockOp', note: 'Small top-up', createdAt: '2026-12-05T10:05:00' },
  { id: 'SM-9009', productId: 'PRD-103', kind: 'adjustment', branchId: 'BR-01', quantity: -1, recordedBy: 'Kidus Haile', note: 'Display unit damaged — written off', createdAt: '2026-12-03T14:00:00' },
  { id: 'SM-9010', productId: 'PRD-013', kind: 'return', branchId: 'BR-02', quantity: 1, recordedBy: 'Rediet Assefa', note: 'Customer return, undamaged', createdAt: '2026-12-02T17:20:00' },
];

export const STOCK_TRANSFERS: StockTransfer[] = [
  {
    id: 'TR-501',
    productId: 'PRD-105',
    fromBranchId: 'BR-01',
    toBranchId: 'BR-03',
    quantity: 1,
    status: 'received',
    requestedBy: 'Kidus Haile',
    note: 'Move one gold piece to Merkato for the weekend market.',
    createdAt: '2026-12-12T11:00:00',
    receivedAt: '2026-12-12T15:30:00',
  },
  {
    id: 'TR-502',
    productId: 'PRD-101',
    fromBranchId: 'BR-01',
    toBranchId: 'BR-02',
    quantity: 1,
    status: 'pending',
    requestedBy: 'Abdi StockOp',
    note: 'Bole Branch is out; Main Shop can spare one.',
    createdAt: '2026-12-13T09:30:00',
    receivedAt: null,
  },
];

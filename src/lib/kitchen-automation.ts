export type KitchenOrderStatus = 'pending' | 'accepted' | 'cooking' | 'done' | 'cancelled';
export type KitchenFilterTab = 'all' | 'pending' | 'cooking' | 'done' | 'cancelled';
export type AnalyticsPeriod = 'today' | 'month' | 'year' | 'all';

export interface KitchenOrderItemLike {
  name: string;
  type: string;
  price: number;
  quantity: number;
  isCustom?: boolean;
  customDetails?: string;
}

export interface KitchenOrderLike {
  id: string;
  name: string;
  phone: string;
  orderType: 'takeout' | 'delivery';
  total: number;
  timestamp: string;
  status: KitchenOrderStatus;
  items: KitchenOrderItemLike[];
  rewardPoints?: number;
  createdAt?: number;
}

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface TrashOrderLike extends KitchenOrderLike {
  removedAt?: number;
}

/**
 * 30일 안전 복구함(임시 휴지통) 유효 주문 필터:
 * - 삭제 시각(removedAt) 기준 30일 이내의 주문만 반환하고 최신 삭제순으로 정렬합니다.
 */
export function filterRecoverableTrashOrders<T extends TrashOrderLike>(
  trashOrders: T[],
  nowMs: number = Date.now()
): T[] {
  return (trashOrders || [])
    .filter((o) => {
      const removedAt = typeof o?.removedAt === 'number' && Number.isFinite(o.removedAt) ? o.removedAt : 0;
      return removedAt > 0 && nowMs - removedAt >= 0 && nowMs - removedAt <= THIRTY_DAYS_MS;
    })
    .sort((a, b) => (b.removedAt || 0) - (a.removedAt || 0));
}

export function getTrashRemainingDays(removedAt?: number, nowMs: number = Date.now()): number {
  if (!removedAt || !Number.isFinite(removedAt)) return 0;
  const remaining = THIRTY_DAYS_MS - Math.max(0, nowMs - removedAt);
  if (remaining <= 0) return 0;
  return Math.max(1, Math.ceil(remaining / (24 * 60 * 60 * 1000)));
}

export interface CrmCustomerSummary<T extends KitchenOrderLike = KitchenOrderLike> {
  name: string;
  phone: string;
  orderCount: number;
  totalSpent: number;
  totalPoints: number;
  lastOrderDate: string;
  lastOrderMs: number;
  orders: T[];
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function normalizePhoneDigits(phone?: string): string {
  return String(phone || '').replace(/\D/g, '');
}

export function getKstDateParts(ms: number): {
  year: string;
  month: string;
  day: string;
  ym: string;
  ymd: string;
  mdSlash: string;
} {
  const kst = new Date(ms + KST_OFFSET_MS);
  const year = String(kst.getUTCFullYear());
  const month = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const day = String(kst.getUTCDate()).padStart(2, '0');
  return {
    year,
    month,
    day,
    ym: `${year}-${month}`,
    ymd: `${year}-${month}-${day}`,
    mdSlash: `${month}/${day}`,
  };
}

export function resolveOrderTimestampMs(order?: Pick<KitchenOrderLike, 'id' | 'createdAt' | 'timestamp'>): number {
  if (!order) return 0;
  if (typeof order.createdAt === 'number' && Number.isFinite(order.createdAt) && order.createdAt > 0) {
    return order.createdAt;
  }
  const idMatch = String(order.id || '').match(/(?:ord-|order_)(\d{13})/);
  if (idMatch) {
    const parsed = Number(idMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const ts = String(order.timestamp || '').trim();
  if (ts && /\d{4}/.test(ts)) {
    const normalized = ts.replace(/\./g, '-');
    const parsed = Date.parse(normalized);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

/**
 * 주방 전광판(KDS) 표시용 주문 필터:
 * - 'all' 탭에서는 완료('done') 주문을 즉시 숨겨 조리 중/대기 주문만 유지합니다.
 * - 원본 orders 배열에서는 제거하지 않으므로 매출 통계 및 단골 고객 장부(CRM) 데이터는 보존됩니다.
 */
export function filterKdsDisplayOrders<T extends KitchenOrderLike>(
  orders: T[],
  filterTab: KitchenFilterTab
): T[] {
  return orders.filter((order) => {
    if (filterTab === 'all') return order.status !== 'done';
    if (filterTab === 'cooking') return order.status === 'cooking' || order.status === 'accepted';
    return order.status === filterTab;
  });
}

/**
 * 매출 통계 기간별 필터:
 * - timestamp가 시간 문자열("오후 02:30")만 포함하더라도 createdAt 또는 주문 ID의 밀리초 타임스탬프를
 *   한국 표준시(KST) YYYY-MM-DD 기준으로 대조해 오늘 매출 0원 오류를 방지합니다.
 */
export function filterAnalyticsOrdersByPeriod<T extends KitchenOrderLike>(
  orders: T[],
  period: AnalyticsPeriod,
  nowMs: number = Date.now()
): T[] {
  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  if (period === 'all') return validOrders;

  const today = getKstDateParts(nowMs);

  return validOrders.filter((order) => {
    const orderMs = resolveOrderTimestampMs(order);
    if (orderMs > 0) {
      const orderDate = getKstDateParts(orderMs);
      if (period === 'today') return orderDate.ymd === today.ymd;
      if (period === 'month') return orderDate.ym === today.ym;
      if (period === 'year') return orderDate.year === today.year;
      return true;
    }

    const ts = String(order.timestamp || '');
    if (period === 'today') {
      return ts.includes(today.ymd) || ts.includes(today.mdSlash);
    }
    if (period === 'month') {
      return ts.includes(today.ym);
    }
    if (period === 'year') {
      return ts.includes(today.year);
    }
    return true;
  });
}

/**
 * 단골 고객 장부(CRM) 실시간 집계:
 * - 전화번호 숫자 정규화로 하이픈 유무와 무관하게 동일 고객으로 합산합니다.
 * - 취소 주문을 제외한 주문 건수(단골 횟수), 누적 결제액, 포인트, 주문 내역을 실시간 누적합니다.
 */
export function buildCrmCustomerList<T extends KitchenOrderLike>(
  orders: T[],
  searchQuery: string = ''
): CrmCustomerSummary<T>[] {
  const customerMap: Record<string, CrmCustomerSummary<T>> = {};

  orders.forEach((order) => {
    const phoneKey = normalizePhoneDigits(order.phone);
    if (!phoneKey) return;

    const orderMs = resolveOrderTimestampMs(order);
    const displayTimestamp = order.timestamp || (orderMs > 0 ? getKstDateParts(orderMs).ymd : '');

    if (!customerMap[phoneKey]) {
      customerMap[phoneKey] = {
        name: order.name || '고객',
        phone: order.phone,
        orderCount: 0,
        totalSpent: 0,
        totalPoints: 0,
        lastOrderDate: displayTimestamp,
        lastOrderMs: orderMs,
        orders: [],
      };
    }

    const entry = customerMap[phoneKey];
    entry.orders.push(order);

    if (order.status !== 'cancelled') {
      entry.orderCount += 1;
      entry.totalSpent += order.total || 0;
      entry.totalPoints += order.rewardPoints || Math.round((order.total || 0) * 0.02);
    }

    if (orderMs > 0 && orderMs >= entry.lastOrderMs) {
      entry.lastOrderMs = orderMs;
      if (displayTimestamp) entry.lastOrderDate = displayTimestamp;
    } else if (!entry.lastOrderDate && displayTimestamp) {
      entry.lastOrderDate = displayTimestamp;
    }

    if (order.name && order.name !== '고객') {
      entry.name = order.name;
    }
    if (order.phone && order.phone.includes('-') && !entry.phone.includes('-')) {
      entry.phone = order.phone;
    }
  });

  const list = Object.values(customerMap).sort(
    (a, b) => b.totalSpent - a.totalSpent || b.orderCount - a.orderCount
  );

  const trimmed = searchQuery.trim().toLowerCase();
  if (!trimmed) return list;

  const queryDigits = normalizePhoneDigits(trimmed);
  return list.filter(
    (c) =>
      c.name.toLowerCase().includes(trimmed) ||
      c.phone.toLowerCase().includes(trimmed) ||
      (queryDigits.length > 0 && normalizePhoneDigits(c.phone).includes(queryDigits))
  );
}

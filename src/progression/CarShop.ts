import { ALL_CAR_IDS, isValidCarId, type CarId } from './VehicleVisualLoadout';
import type { PerformanceClass } from './PerformanceCalculator';

export type CarShopTier = PerformanceClass;

export interface CarShopEntry {
  carId: CarId;
  tier: CarShopTier;
  price: number;
  msrp: number;
  freeStarter: boolean;
}

export const CAR_SHOP_CATALOG_VERSION = 2;

export const CAR_SHOP_CATALOG: readonly CarShopEntry[] = [
  { carId: 'apex-v12', tier: 'A', price: 0, msrp: 280_000, freeStarter: true },
  { carId: 'drift-k', tier: 'A', price: 180_000, msrp: 180_000, freeStarter: false },
  { carId: 'phantom-x', tier: 'S1', price: 680_000, msrp: 680_000, freeStarter: false },
  { carId: 'valkyrie-gt', tier: 'S1', price: 1_580_000, msrp: 1_580_000, freeStarter: false },
  { carId: 'eclipse-evo', tier: 'S2', price: 1_980_000, msrp: 1_980_000, freeStarter: false },
];

const BY_ID: Record<CarId, CarShopEntry> = Object.fromEntries(
  CAR_SHOP_CATALOG.map((entry) => [entry.carId, entry])
) as Record<CarId, CarShopEntry>;

export interface CarShopStateLike {
  freeCars: CarId[];
  paidCars: Partial<Record<CarId, [number, number]>>;
  veteranGrantV1: boolean;
}

export function getCarShopEntry(carId: string): CarShopEntry {
  return isValidCarId(carId) ? BY_ID[carId] : BY_ID['apex-v12'];
}

export function getCarPrice(carId: string): number {
  return getCarShopEntry(carId).price;
}

export function isCarOwnedInShop(carId: string, shop?: CarShopStateLike | null): boolean {
  if (!isValidCarId(carId)) return false;
  if (BY_ID[carId].freeStarter) return true;
  if (!shop) return true; // Headless fallback when no ProfileRepository is bound
  if (shop.veteranGrantV1) return true;
  if (shop.freeCars.includes(carId)) return true;
  return Object.hasOwn(shop.paidCars, carId);
}

export function getOwnedCarIds(shop?: CarShopStateLike | null): CarId[] {
  return ALL_CAR_IDS.filter((id) => isCarOwnedInShop(id, shop));
}

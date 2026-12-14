import { CATS, pick } from '@/data/catalog';
import type { Cat, Garment } from '@/data/types';

/**
 * Outfit rules (business logic, no UI): an outfit is one garment per category
 * (torso, piernas, calzado), drawn at random from the closet.
 */

/** Categories the closet has no garment for yet. An outfit needs all three. */
export function missingCategories(items: readonly Garment[]) {
  return CATS.filter((c) => !items.some((i) => i.cat === c.id));
}

/** Garments of one category. */
export function garmentsOf(items: readonly Garment[], cat: Cat) {
  return items.filter((x) => x.cat === cat);
}

/**
 * Draws a garment of `cat`, avoiding `current` (the one on screen) when there is another option,
 * so rerolling always changes something if it can.
 */
export function drawGarment(items: readonly Garment[], cat: Cat, current?: Garment | null) {
  const pool = garmentsOf(items, cat);
  const others = pool.filter((x) => !current || x.id !== current.id);
  return pick(others.length ? others : pool);
}

/** A whole outfit: one random garment per category, in slab order. */
export function drawOutfit(items: readonly Garment[], current?: readonly (Garment | null)[] | null) {
  return CATS.map((c, i) => drawGarment(items, c.id, current?.[i]));
}

/** True while every garment of the outfit still exists in the closet. */
export function isOutfitValid(outfit: readonly Garment[] | null, items: readonly Garment[]) {
  return !!outfit && outfit.every((o) => items.some((i) => i.id === o.id));
}

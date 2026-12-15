/** Item visuals when no photo is uploaded: a Wikimedia Commons photo by dish keywords, over a tinted tile per group.
 *  Photos are listed in food-photos.json, filled by `scripts/fetch-food-images.mjs`. */
import categories from './food-categories.json'
import photos from './food-photos.json'

export interface Photo { url: string; author: string; link: string; license: string }

const RULES = categories.map((c) => ({ slug: c.slug, re: new RegExp(c.match, 'i') }))
const PHOTOS: Record<string, Photo[] | undefined> = photos
const TINTS = ['#e8a85a', '#d9674c', '#7dae5a', '#5b9bd5', '#c77dbb', '#e2c25b', '#4fb3a9', '#d98c4a', '#8e7cc3', '#e07a8a']

export function foodPhoto(name: string): Photo | undefined {
  const rule = RULES.find((r) => r.re.test(name))
  const set = rule && PHOTOS[rule.slug]
  if (!set?.length) return undefined
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return set[h % set.length] // the same dish always gets the same photo
}
export function groupTint(groupId: number) {
  return TINTS[Math.abs(groupId) % TINTS.length]
}

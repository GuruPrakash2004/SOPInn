/**
 * Downloads freely licensed dish photos from Wikimedia Commons into public/food/ and lists them,
 * with author, licence and source page, in src/ui/food-photos.json. No key is needed.
 * Only the generic category queries are sent, never menu or client data.
 *
 *   node scripts/fetch-food-images.mjs
 *
 * To drop a wrong photo, remove it from food-photos.json (and public/food). Delete a category's
 * list to fetch that category again.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const PER_CATEGORY = 12
const HEADERS = { 'User-Agent': 'FoodImageFetcher/1.0 (menu photo downloader)' }
const file = (p) => new URL(`../${p}`, import.meta.url)
const categories = JSON.parse(readFileSync(file('src/ui/food-categories.json'), 'utf8'))
const photos = JSON.parse(readFileSync(file('src/ui/food-photos.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const plain = (html) => String(html ?? '').replace(/<[^>]*>/g, '').trim().slice(0, 80)
mkdirSync(file('public/food/'), { recursive: true })

async function get(url) {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { headers: HEADERS })
    if (res.ok) return res
    if (i === 4 || (res.status !== 429 && res.status < 500)) throw new Error(`HTTP ${res.status}`)
    await sleep(Math.max(Number(res.headers.get('retry-after')) || 0, 5 * (i + 1)) * 1000)
  }
}

for (const c of categories) {
  if (!c.query || photos[c.slug]?.length) continue
  const params = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '40',
    gsrsearch: `${c.query} filetype:bitmap`, prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '500',
  })
  try {
    const data = await (await get(`https://commons.wikimedia.org/w/api.php?${params}`)).json()
    const found = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index)
      .map((p) => p.imageinfo?.[0])
      .filter((i) => i && i.mime === 'image/jpeg' && i.width >= 800 && i.width / i.height > 1.1 && i.width / i.height < 2)
      .filter((i) => /^(CC0|CC BY|Public domain)/i.test(i.extmetadata?.LicenseShortName?.value ?? ''))
      .slice(0, PER_CATEGORY)
    const list = []
    for (const i of found) {
      const name = `${c.slug}-${list.length + 1}.jpg`
      try {
        writeFileSync(file(`public/food/${name}`), Buffer.from(await (await get(i.thumburl)).arrayBuffer()))
      } catch (e) { console.warn(`${name}: ${e.message}`); continue }
      list.push({ url: `/food/${name}`, author: plain(i.extmetadata.Artist?.value) || 'Unknown', license: i.extmetadata.LicenseShortName.value, link: i.descriptionurl })
      await sleep(700)
    }
    if (list.length) photos[c.slug] = list
    writeFileSync(file('src/ui/food-photos.json'), JSON.stringify(photos, null, 1) + '\n')
    console.log(`${c.slug}: ${list.length}`)
  } catch (e) { console.warn(`${c.slug}: ${e.message}`) }
  await sleep(1000)
}

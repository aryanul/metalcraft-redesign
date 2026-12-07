import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger)
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const small = innerWidth < 760
const portrait = matchMedia('(max-width: 760px), (max-aspect-ratio: 5/4)') // copy sits under the steel, not beside it
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const ramp = (v, a, b) => clamp01((v - a) / (b - a))
const easeOut = (t) => 1 - Math.pow(1 - t, 3)

/* ---------- film: pre-rendered frames scrubbed by scroll ---------- */
const FRAMES = 320
const set = small ? 'sm' : 'lg'
const frameSrc = (i) => `${import.meta.env.BASE_URL}film/${set}/f${String(i).padStart(4, '0')}.webp`
const canvas = document.getElementById('film'), ctx = canvas.getContext('2d')
const frames = new Array(FRAMES)
let want = 0, drawn = -1

function load(i) {
  if (frames[i]) return
  const img = new Image(); img.decoding = 'async'; img.src = frameSrc(i)
  img.onload = () => { if (drawn < 0 || Math.abs(i - want) < Math.abs(drawn - want)) draw() }
  frames[i] = img
}
// coarse pass first so scrubbing works while the rest streams in
load(0)
const order = []
for (const step of [16, 4, 1]) for (let i = 0; i < FRAMES; i += step) order.push(i)
let next = 0
;(function pump() { // keep a few requests in flight
  let inflight = frames.filter((f) => f && !f.complete).length
  while (inflight < 6 && next < order.length) { if (!frames[order[next]]) { load(order[next]); inflight++ } next++ }
  if (next < order.length) setTimeout(pump, 60)
})()

const ready = (img) => img && img.complete && img.naturalWidth
function draw() {
  let i = want, j = want
  while (i >= 0 && !ready(frames[i])) i--
  while (j < FRAMES && !ready(frames[j])) j++
  const k = i < 0 ? j : j >= FRAMES ? i : want - i <= j - want ? i : j
  const img = frames[k]; if (!ready(img)) return
  // landscape: cover-fit. portrait: fit the sheet (and later the whole gate) into the upper part of the screen,
  // the film's black background fills the rest and the copy sits underneath
  const cw = canvas.width, ch = canvas.height, iw = img.naturalWidth, ih = img.naturalHeight
  // the sheet starts at the film's centre and settles right of it from the laser cut on
  const s = portrait.matches ? Math.min(ch * 0.62 / ih, cw / (0.54 * iw)) : Math.max(cw / iw, ch / ih)
  const fx = 0.5 + 0.115 * ramp(k, 30, 80)
  const x = portrait.matches ? cw / 2 - iw * s * fx : (cw - iw * s) / 2, y = portrait.matches ? ch * 0.36 - ih * s / 2 : (ch - ih * s) / 2
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch)
  ctx.drawImage(img, x, y, iw * s, ih * s)
  drawn = k
}
function resize() {
  const dpr = Math.min(devicePixelRatio, 2)
  canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr
  drawn = -1; draw()
}
addEventListener('resize', resize); resize()

/* ---------- story copy beats, keyed to film frames ---------- */
const beats = [...document.querySelectorAll('.beat')]
const BEATS = [[-1, 0, 26, 40], [62, 80, 176, 192], [206, 216, 244, 254], [272, 284, 999, 999]] // fade in a→b, hold, fade out c→d
const hint = document.getElementById('hint')
function setBeats(f) {
  beats.forEach((el, i) => {
    const [a, b, c, d] = BEATS[i]
    const v = Math.min(a < 0 ? 1 : easeOut(ramp(f, a, b)), 1 - ramp(f, c, d))
    el.style.opacity = v
    el.style.filter = reduced ? 'none' : `blur(${(1 - v) * 6}px)`
    el.style.transform = portrait.matches ? `translateY(${(1 - v) * 30}px)` : `translateY(calc(-50% + ${(1 - v) * 30}px))`
  })
  hint.style.opacity = 1 - ramp(f, 2, 14)
}
ScrollTrigger.create({
  trigger: '.story', start: 'top top', end: 'bottom bottom',
  onUpdate: (st) => {
    const f = st.progress * (FRAMES - 1)
    want = Math.round(f); if (want !== drawn) draw()
    setBeats(f)
  },
})
setBeats(0)

/* ---------- finishes ---------- */
const finView = document.getElementById('finView')
const FIN = { hairline: 'Hairline', mirror: 'Gloss', gold: 'Gold', bronze: 'Bronze', titanium: 'Titanium', black: 'Black' }
finView.innerHTML = Object.entries(FIN).map(([k, label], i) =>
  `<img src="${import.meta.env.BASE_URL}film/${set}/${k}.webp" alt="Laser-cut jali sheet in ${label} finish" data-fin="${k}" loading="lazy" ${i ? '' : 'class="is-on"'} />`).join('')
document.querySelectorAll('.chips [data-fin]').forEach((btn) => btn.addEventListener('click', () => {
  document.querySelectorAll('.chips [data-fin]').forEach((b) => b.setAttribute('aria-pressed', b === btn))
  finView.querySelectorAll('img').forEach((img) => img.classList.toggle('is-on', img.dataset.fin === btn.dataset.fin))
}))

/* ---------- phone menu ---------- */
const nav = document.querySelector('.nav'), menuBtn = nav.querySelector('.nav__menu')
const setMenu = (open) => { nav.classList.toggle('is-open', open); menuBtn.setAttribute('aria-expanded', open) }
menuBtn.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')))
nav.querySelectorAll('nav a').forEach((a) => a.addEventListener('click', () => setMenu(false)))
addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false) })
// the orange Enquiry pill turns black over the orange contact section
new IntersectionObserver(([e]) => nav.classList.toggle('on-laser', e.isIntersecting), { rootMargin: '0px 0px -92% 0px' }).observe(document.getElementById('contact'))

/* ---------- smooth scroll ---------- */
if (!reduced) {
  const lenis = new Lenis({ lerp: 0.09 })
  lenis.on('scroll', ScrollTrigger.update)
  gsap.ticker.add((time) => lenis.raf(time * 1000))
  gsap.ticker.lagSmoothing(0)
  document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); lenis.scrollTo(a.getAttribute('href')) }))
}

/* ---------- projects strip ---------- */
const track = document.querySelector('.projects__track')
const trackLen = () => track.scrollWidth - innerWidth
gsap.to(track, { x: () => -trackLen(), ease: 'none', scrollTrigger: { trigger: '.projects', pin: true, scrub: 1, end: () => '+=' + trackLen(), invalidateOnRefresh: true } })

/* ---------- archive: their product photos, filterable ---------- */
const LABELS = { railings: 'SS railings', 'glass-railings': 'Aluminium glass railings', 'laser-cut': 'Laser cut work', doors: 'Laser-cut doors', gates: 'Gates', canopies: 'Canopy',
  signage: 'Signage', 'designer-sheets': "D'Ziner sheets", tiles: 'SS tiles & mosaic', kitchen: 'Commercial kitchen', 'line-managers': 'Line managers', furniture: 'Chairs & furniture' }
const work = import.meta.glob('./work/*/*.jpg', { eager: true, query: '?url', import: 'default' })
const byCat = {}
for (const [path, url] of Object.entries(work)) (byCat[path.split('/')[2]] ??= []).push(url)
const cats = Object.keys(LABELS).filter((c) => byCat[c])
// "All" interleaves categories so the first screen is varied
const mixed = []
for (let i = 0; mixed.length < 44; i++) { let added = false; for (const c of cats) if (byCat[c][i]) { mixed.push([c, byCat[c][i]]); added = true } if (!added) break }
const grid = document.getElementById('grid'), filters = document.getElementById('filters'), lightbox = document.getElementById('lightbox')
let refreshTimer
const refreshSoon = () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 250) }
function show(cat) {
  const items = cat === 'all' ? mixed : byCat[cat].map((u) => [cat, u])
  grid.innerHTML = items.map(([c, u]) => `<button class="tile" data-cat="${c}" data-src="${u}"><img src="${u}" alt="${LABELS[c]}" loading="lazy" /><span>${LABELS[c]}</span></button>`).join('')
  filters.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cat === cat))
  grid.querySelectorAll('img').forEach((img) => img.addEventListener('load', refreshSoon, { once: true }))
  refreshSoon()
}
filters.innerHTML = `<button data-cat="all">All</button>` + cats.map((c) => `<button data-cat="${c}">${LABELS[c]}<sup>${byCat[c].length}</sup></button>`).join('')
filters.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.cat) })
grid.addEventListener('click', (e) => {
  const tile = e.target.closest('.tile'); if (!tile) return
  let img = lightbox.querySelector('img')
  if (!img) { img = document.createElement('img'); lightbox.insertBefore(img, lightbox.querySelector('p')) }
  img.src = tile.dataset.src; img.alt = LABELS[tile.dataset.cat]
  lightbox.querySelector('p').textContent = LABELS[tile.dataset.cat]
  lightbox.showModal()
})
lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close() })
show('all')

/* ---------- clients ---------- */
const logos = import.meta.glob('./clients/*', { eager: true, query: '?url', import: 'default' })
document.getElementById('coins').innerHTML = Object.entries(logos).map(([path, url]) => {
  const name = path.split('/').pop().replace(/\.\w+$/, '').replace(/-/g, ' ')
  return `<div class="coin"><img src="${url}" alt="${name}" loading="lazy" /></div>`
}).join('')
if (!reduced) gsap.fromTo('.coin', small ? { rotateY: -25, rotateX: 8 } : { rotateY: -70, rotateX: 20 }, { rotateY: small ? 10 : 25, rotateX: small ? -4 : -10, ease: 'none', stagger: 0.02, scrollTrigger: { trigger: '.coins', start: 'top bottom', end: 'bottom 40%', scrub: true } })

addEventListener('load', () => ScrollTrigger.refresh())
document.querySelectorAll('.proj img').forEach((img) => img.addEventListener('load', refreshSoon, { once: true }))

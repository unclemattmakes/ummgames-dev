/**
 * Where the little people of pixel-people.ts stand: on top of a card, on a podium's steps, or beside a
 * bubble with something to say. They take no room in the layout. They stand over the card's top edge
 * where the screen has room there, twice the size where there is more, and are gone where there is none.
 *
 *   card.innerHTML = crew(personSvg(driver) + personSvg(friend), { confetti: won }) + body
 *   hopLetters(card)
 *   fitCrew(card)          // once it is on the page, and again on a resize
 *
 * The first half is markup from its arguments; `fitCrew` and `hopLetters` touch the page. The style is
 * pixel-people.css. docs/pixel-ui.md in the kit shows them.
 */
import { PERSON } from './pixel-people'

/** People on top of a card: the card's first child. `confetti` falls over the card twice. */
export function crew(people: string, o: { cls?: string; confetti?: boolean } = {}): string {
  const cls = `px-crew${o.cls ? ` ${o.cls}` : ''}`
  return `<div class="${cls}" aria-hidden="true">${people}${o.confetti ? confetti() : ''}</div>`
}

/** Squares of the UI's pixel over a win. Where each falls is fixed, so a card drawn again is the same. */
export function confetti(n = 22): string {
  const bits = Array.from(
    { length: n },
    (_, i) => `<i style="--i:${i};--x:${(i * 37 + 11) % 100}"></i>`,
  )
  return `<span class="px-confetti">${bits.join('')}</span>`
}

/**
 * The first three on their steps, the winner in the middle, for `crew(podium([...]))`. `order` is their
 * drawings from the first; a fourth stands on the ground beside them. An empty place has no step.
 */
export function podium(order: readonly (string | undefined)[]): string {
  const stand = (who: string | undefined, step: number): string =>
    who ? `<span class="px-step px-step-${step}">${who}${step < 4 ? '<i></i>' : ''}</span>` : ''
  return stand(order[1], 2) + stand(order[0], 1) + stand(order[2], 3) + stand(order[3], 4)
}

/** A bubble, its tail to the left, or to the right of the words with `right`. `words` is markup. */
export function bubble(words: string, o: { right?: boolean; cls?: string } = {}): string {
  const cls = `px-say${o.right ? ' px-say-right' : ''}${o.cls ? ` ${o.cls}` : ''}`
  return `<span class="${cls}">${words}</span>`
}

/** The most rows a hop lifts someone, and the winner's step. */
const HOP = 4
const STEP = 8

/** UI pixels to each of a person's own for `room` CSS pixels over a card: 2, 1, or 0 for no room. */
export function crewSize(room: number, px: number, steps = false): 0 | 1 | 2 {
  const need = (n: number): number => ((PERSON + HOP) * n + (steps ? STEP : 0) + 1) * px
  return room >= need(2) ? 2 : room >= need(1) ? 1 : 0
}

/**
 * Sets a card's crew to the room over it, now that the card is laid out, as `data-crew` on the card: 2,
 * 1 or 0. A game that would rather show a face in the card's header where there is no room hangs that
 * on `[data-crew="0"]`. Returns the size.
 */
export function fitCrew(card: HTMLElement): 0 | 1 | 2 {
  const on = card.querySelector<HTMLElement>(':scope > .px-crew')
  if (!on) {
    delete card.dataset.crew
    return 0
  }
  const px = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'))
  const at = card.getBoundingClientRect()
  let size = crewSize(at.top, px || 2, on.querySelector('.px-step') !== null)
  card.dataset.crew = String(size)
  // Several abreast at twice the size can be wider than a small phone's card.
  if (size === 2) {
    const past = [...on.querySelectorAll('.px-person, .px-say')].some((e) => {
      const r = e.getBoundingClientRect()
      return r.left < at.left || r.right > at.right
    })
    if (past) size = 1
    card.dataset.crew = String(size)
  }
  return size
}

/**
 * Splits the words of each `.px-hop` under `root` into letters, so they hop in one after another. A
 * screen reader still gets the words whole.
 */
export function hopLetters(root: ParentNode): void {
  for (const el of root.querySelectorAll('.px-hop')) {
    const words = el.textContent ?? ''
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', words)
    el.replaceChildren(
      ...[...words].map((ch, i) => {
        const s = document.createElement('i')
        s.textContent = ch === ' ' ? '\u00a0' : ch
        s.style.setProperty('--i', String(i))
        return s
      }),
    )
  }
}

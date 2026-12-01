export const overlaps = (a, b) => Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end)
export const validCapacity = cap => Number.isInteger(cap) && cap >= 10

export function registrationError(session, existing, count) {
  if (!session.published) return 'This class is not published.'
  if (existing.some(item => item.id === session.id)) return 'This Scout is already registered for this class.'
  if (count >= session.cap) return 'This class is full.'
  if (existing.some(item => overlaps(item, session))) return 'This class overlaps another class on the Scout’s schedule.'
}

export function eventPhase(event, now = Date.now()) {
  if (now >= Date.parse(event.end)) return 'ended'
  if (now >= Date.parse(event.start)) return 'active'
  return 'upcoming'
}

export function seedDemo(state, makeUser) {
  if (state.users.some(user => user.demo)) return
  const admin = { ...makeUser('Alex Morgan', 'administrator@example.test', 'demo-only', 'admin'), demo: true }
  const counselor = { ...makeUser('Jamie Brooks', 'counselor@example.test', 'demo-only', 'counselor'), demo: true }
  const parent = { ...makeUser('Sam Taylor', 'leader@example.test', 'demo-only', 'parent'), demo: true }
  state.users.push(admin, counselor, parent)
  const date = (days, hour = 15) => {
    const value = new Date()
    value.setUTCDate(value.getUTCDate() + days)
    value.setUTCHours(hour, 0, 0, 0)
    return value.toISOString()
  }
  state.events.push(
    { id: 'summer', owner: admin.id, name: 'Pine Ridge Summer Camp', location: 'Pine Ridge Scout Reservation', description: 'A week of merit badge classes, camp skills, and time outdoors. Choose classes when you register your Scout.', published: true, start: date(28), end: date(33, 22) },
    { id: 'skills', owner: admin.id, name: 'Outdoor Skills Weekend', location: 'Cedar Creek Campground', description: 'Build confidence with hands-on practice in camp setup, navigation, and outdoor safety.', published: true, start: date(54), end: date(55, 22) },
    { id: 'expo', owner: admin.id, name: 'Merit Badge Workshop', location: 'Maple Grove Community Center', description: 'A full day of counselor-led workshops.', published: true, start: date(82), end: date(82, 22) }
  )
  const examples = [
    ['Camping', 'camping', ['Explain Leave No Trace principles.', 'Plan an overnight campout.', 'Demonstrate how to pitch a tent.']],
    ['First Aid', 'first-aid', ['Explain how to get emergency help.', 'Demonstrate basic first aid skills.', 'Prepare a personal first aid kit.']],
    ['Orienteering', 'orienteering', ['Describe how to orient a map.', 'Explain the parts of a compass.', 'Complete a practice course.']]
  ]
  for (const [name, id, texts] of examples) {
    const requirements = texts.map((text, index) => ({ id: `${id}-${index}`, number: String(index + 1), text }))
    state.badges.push({ id, name, source: `https://www.scouting.org/merit-badges/${id}/`, requirements, demo: true })
    state.classes.push({
      id: `${id}-class`, badge: id, event: 'summer', counselor: counselor.id, published: true, cap: 16,
      start: date(29, 14 + examples.findIndex(example => example[1] === id)), end: date(29, 15 + examples.findIndex(example => example[1] === id)),
      requirements: requirements.map(item => item.id), plan: 'Meet at the activity shelter. Review the day’s requirements before starting the practical exercise.'
    })
  }
  state.scouts.push({ id: 'riley', name: 'Riley Taylor', owner: parent.id })
  state.registrations.push({ scout: 'riley', event: 'summer', present: false })
  state.enrollments.push({ scout: 'riley', classId: 'camping-class', attendance: {}, progress: { 'camping-0': new Date().toISOString() }, comment: 'Riley explained how to leave a campsite ready for the next group.' })
}

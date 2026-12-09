import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function openStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const keyFile = join(dir, 'data.key')
  const externalKey = process.env.DATA_KEY
  let key
  if (externalKey) {
    if (!/^[0-9a-f]{64}$/i.test(externalKey)) throw new Error('DATA_KEY must contain 64 hexadecimal characters.')
    key = Buffer.from(externalKey, 'hex')
  } else {
    try { writeFileSync(keyFile, randomBytes(32), { flag: 'wx', mode: 0o600 }) }
    catch (error) { if (error.code !== 'EEXIST') throw error }
    key = readFileSync(keyFile)
  }
  const database = new DatabaseSync(join(dir, 'trailhead.sqlite'))
  database.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, payload BLOB NOT NULL)')
  const read = database.prepare('SELECT payload FROM state WHERE id = 1')
  const write = database.prepare('INSERT OR REPLACE INTO state VALUES (1, ?)')
  function load() {
    const row = read.get()
    if (!row) return { users: [], events: [], badges: [], classes: [], scouts: [], registrations: [], enrollments: [], revision: 0 }
    const data = Buffer.from(row.payload)
    const decrypt = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    decrypt.setAuthTag(data.subarray(12, 28))
    return JSON.parse(Buffer.concat([decrypt.update(data.subarray(28)), decrypt.final()]))
  }
  function update(change) {
    database.exec('BEGIN IMMEDIATE')
    try {
      const state = load()
      const result = change(state)
      state.revision++
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()])
      write.run(Buffer.concat([iv, cipher.getAuthTag(), ciphertext]))
      database.exec('COMMIT')
      return result
    } catch (error) {
      database.exec('ROLLBACK')
      throw error
    }
  }
  return { load, update }
}

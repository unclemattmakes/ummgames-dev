// @ts-check
/**
 * The desktop build's saves: one JSON file per save in a folder of their own, so Steam Cloud can
 * sync the folder with no code. Plain Node, so tests run it without Electron.
 *
 * A write goes to a temp file, the old save becomes `.bak`, and the temp file takes its place, so
 * a crash at any point leaves a whole save. Sync on purpose: the writes are small, and each one is
 * on disk before the shell takes the next message, so Quit can never overtake a save.
 *
 * A save's name is lower-case letters only (`meta`, `settings`), and not a Windows device name
 * (`con`, `nul`, `aux`, `prn`): anything else is refused, so a name can never reach outside the
 * folder or open a device.
 */

const fs = require('node:fs')
const path = require('node:path')

/** The largest save, in bytes of UTF-8. */
const MAX_BYTES = 4 * 1024 * 1024

/** Names Windows keeps for devices, with any extension. Digits are already refused (com1, lpt1). */
const DEVICES = Object.freeze(['con', 'nul', 'aux', 'prn'])

/** @param {string} dir @param {unknown} name */
const fileFor = (dir, name) =>
  typeof name === 'string' && /^[a-z]+$/.test(name) && !DEVICES.includes(name)
    ? path.join(dir, `${name}.json`)
    : null

/** A file's text when it is one whole JSON value; else null. @param {string} file */
function whole(file) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    JSON.parse(text)
    return text
  } catch {
    return null
  }
}

/**
 * A save's text, from its backup if the file is broken; null when there is neither.
 * @param {string} dir
 * @param {string} name
 * @returns {string | null}
 */
function readSave(dir, name) {
  const file = fileFor(dir, name)
  if (!file) return null
  return whole(file) ?? whole(`${file}.bak`)
}

/**
 * Writes a save. False for a bad name, or text that is not one whole JSON value.
 * @param {string} dir
 * @param {string} name
 * @param {unknown} text
 * @returns {boolean}
 */
function writeSave(dir, name, text) {
  const file = fileFor(dir, name)
  if (!file || typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) return false
  try {
    JSON.parse(text)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, text)
    if (whole(file) !== null) fs.renameSync(file, `${file}.bak`)
    fs.renameSync(tmp, file)
    return true
  } catch {
    return false
  }
}

module.exports = { readSave, writeSave, MAX_BYTES, DEVICES }

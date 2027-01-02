// @ts-check
/**
 * `umm-dev steam-machine` without the machine: a stand-in answers for ssh, scp and rsync and keeps
 * what was asked. What it cannot see is whether the real ones still take these words.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import {
  addressFile,
  cygwin,
  differences,
  gameRunning,
  launch,
  look,
  PROTON,
  quote,
  steamMachine,
  titleOf,
  upload,
} from '../../src/desktop/steam-machine.mjs'

const BIN = fileURLToPath(new URL('../../bin/umm-dev.mjs', import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'umm-steam-machine-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

const touch = (/** @type {string} */ file) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '')
}
const env = {
  LOCALAPPDATA: path.join(tmp, 'local'),
  'ProgramFiles(x86)': path.join(tmp, 'programs'),
  USERPROFILE: path.join(tmp, 'user'),
  SystemRoot: 'C:/Windows',
}
touch(path.join(env.LOCALAPPDATA, 'steamos-devkit/steamos-devkit/devkit_rsa'))
touch(
  path.join(
    env['ProgramFiles(x86)'],
    'Steam/steamapps/common/SteamOSDevkitClient/windows-client/cygroot/bin/rsync.exe',
  ),
)
const root = path.join(tmp, 'game')
touch(path.join(root, 'dist-electron/win-unpacked/MyGame.exe'))
const title = titleOf({ root, exe: 'dist-electron/win-unpacked/MyGame.exe' })

let homes = 0
/**
 * A machine that answers each command by the first word of `answers` found in it.
 * @param {Record<string, string | { status: number, stdout?: string, stderr?: string }>} [answers]
 */
function machine(answers = {}) {
  const home = path.join(tmp, `home${homes++}`)
  /** @type {{ file: string, args: string[], text: string }[]} */
  const asked = []
  const all = {
    ...answers,
    pgrep: answers.pgrep ?? 'no',
    'prepare-upload': answers['prepare-upload'] ?? '{"directory":"/home/deck/devkit-game/MyGame"}',
    'create-shortcut': answers['create-shortcut'] ?? '{"success":""}',
    'list-shortcuts': answers['list-shortcuts'] ?? '{"gameids":["Other","MyGame"]}',
  }
  const m = steamMachine({
    at: '10.0.0.5',
    home,
    env,
    exec: (file, args) => {
      const text = `${path.basename(file)} ${args.join(' ')}`
      asked.push({ file, args, text })
      const hit = Object.entries(all).find(([word]) => text.includes(word))?.[1] ?? ''
      return typeof hit === 'string'
        ? { status: 0, stdout: `${hit}\n`, stderr: '' }
        : { stdout: '', stderr: '', ...hit }
    },
  })
  const log = /** @type {string[]} */ ([])
  return { m, asked, home, log, say: (/** @type {string} */ l) => log.push(l) }
}
const sent = (/** @type {{ args: string[], text: string }[]} */ asked) =>
  asked.filter((a) => a.text.startsWith('rsync.exe'))

describe('the title', () => {
  it('comes from the exe, and the build is the folder it is in', () => {
    expect(title).toEqual({
      title: 'MyGame',
      exe: 'MyGame.exe',
      build: path.join(root, 'dist-electron', 'win-unpacked'),
    })
    expect(titleOf({ root, exe: 'out/My Game.exe', devkitTitle: 'my-game' }).title).toBe('my-game')
  })

  it('cannot name another folder, or send the whole game', () => {
    for (const devkitTitle of ['', '.', '..', '../x', 'a/b', '-rf', 'a b', "a'b", 'a;b', '~'])
      expect(() => titleOf({ root, exe: 'out/a.exe', devkitTitle }), devkitTitle).toThrow(
        'cannot be a title',
      )
    expect(() => titleOf({ root, exe: 'out/My Game.exe' })).toThrow('desktop.devkitTitle')
    expect(() => titleOf({ root, exe: 'MyGame.exe' })).toThrow('game root')
    expect(() => titleOf({ root, exe: 'out/my-game' })).toThrow('.exe')
    expect(() => titleOf({ root })).toThrow('set desktop.exe')
  })
})

describe('the address', () => {
  it('is remembered for the PC once the machine has answered, and used after that', () => {
    const { m, home } = machine()
    expect(fs.existsSync(addressFile(home))).toBe(false)
    m.run('true')
    expect(fs.readFileSync(addressFile(home), 'utf8')).toBe('10.0.0.5\n')
    expect(steamMachine({ home, env }).address).toBe('10.0.0.5')
  })

  it('is not remembered when nothing answered there', () => {
    const { m, home } = machine({ true: { status: 255, stderr: 'timed out' } })
    expect(() => m.run('true')).toThrow(/timed out\n.*awake.*10\.0\.0\.5/)
    expect(fs.existsSync(addressFile(home))).toBe(false)
  })

  it('is asked for, and never read as an option of ssh', () => {
    const home = path.join(tmp, 'nobody')
    expect(() => steamMachine({ home, env })).toThrow('--at')
    for (const at of ['-oProxyCommand=x', 'a b', 'a;b', 'user@host'])
      expect(() => steamMachine({ at, home, env }), at).toThrow('not an address')
  })

  it('needs the key the client made', () => {
    expect(() => steamMachine({ at: '10.0.0.5', env: {} })).toThrow('no key')
  })
})

describe('what is asked of the machine', () => {
  it('goes by the machine key, and not by an address another device may have', () => {
    const { m, asked } = machine()
    m.run('true')
    expect(asked[0]?.args).toContain('HostKeyAlias=steam-machine')
    expect(asked[0]?.args.slice(-2)).toEqual(['deck@10.0.0.5', 'true'])
  })

  it('looks for the exe without finding itself', () => {
    const { m, asked } = machine({ pgrep: 'yes' })
    expect(gameRunning(m, 'My Game (1).exe')).toBe(true)
    const line = asked[0]?.args.at(-1) ?? ''
    const pattern = new RegExp(/'(.*?)'/.exec(line)?.[1] ?? '')
    expect(pattern.test('Z:\\devkit-game\\g\\My Game (1).exe')).toBe(true)
    expect(pattern.test(line)).toBe(false)
  })

  it('quotes for the two shells', () => {
    expect(quote("it's")).toBe("'it'\\''s'")
    expect(cygwin('C:\\Games\\my game')).toBe('/cygdrive/c/Games/my game')
  })

  it('brings files back into a folder it makes', () => {
    const { m, asked } = machine()
    const into = path.join(tmp, 'back/here')
    m.fetch('logs/*', into)
    expect(fs.existsSync(into)).toBe(true)
    expect(asked[0]?.text).toMatch(/^scp\.exe /)
    expect(asked[0]?.args.slice(-2)).toEqual(['deck@10.0.0.5:logs/*', into])
  })
})

describe('an upload', () => {
  it('sends the build to the title, compares it, registers it and asks Steam', () => {
    const { m, asked, log, say } = machine()
    upload(m, title, say)
    const steps = asked.map(
      (a) =>
        /pgrep|prepare-upload|--checksum|^rsync|create-shortcut|list-shortcuts/.exec(a.text)?.[0],
    )
    expect(steps).toEqual([
      'pgrep',
      'prepare-upload',
      'rsync',
      'rsync',
      'create-shortcut',
      'list-shortcuts',
    ])
    const [send, compare] = sent(asked)
    expect(send?.args.slice(-2)).toEqual([
      `${cygwin(title.build)}/`,
      'deck@10.0.0.5:/home/deck/devkit-game/MyGame/',
    ])
    expect(send?.args).toContain('--delete')
    expect(send?.args).not.toContain('--dry-run')
    expect(compare?.args).toEqual(expect.arrayContaining(['--checksum', '--dry-run']))

    const parms = /--parms '(.*)'$/.exec(asked.at(-2)?.text ?? '')?.[1] ?? ''
    expect(JSON.parse(parms)).toMatchObject({
      gameid: 'MyGame',
      directory: '/home/deck/devkit-game/MyGame',
      argv: ['MyGame.exe'],
      settings: PROTON,
    })
    expect(log.at(-1)).toContain('Devkit Game: MyGame')
  })

  it('writes nothing while the game runs, or when there is no build', () => {
    const playing = machine({ pgrep: 'yes' })
    expect(() => upload(playing.m, title, playing.say)).toThrow('is running on the machine')
    expect(playing.asked).toHaveLength(1)
    const none = machine()
    expect(() => upload(none.m, { ...title, exe: 'Gone.exe' }, none.say)).toThrow(
      'package the game',
    )
    expect(none.asked).toHaveLength(0)
  })

  it('sends nothing into a folder that is not the title', () => {
    for (const directory of [
      '/home/deck',
      '/home/deck/devkit-game/Other',
      '/home/deck/devkit-game/MyGame/..',
      '/home/a b/devkit-game/MyGame',
    ]) {
      const { m, asked, say } = machine({ 'prepare-upload': JSON.stringify({ directory }) })
      expect(() => upload(m, title, say), directory).toThrow('not the title')
      expect(sent(asked)).toHaveLength(0)
    }
  })

  it('does not register a build that was cut off, or is not the same there', () => {
    const cut = machine({ 'rsync.exe': { status: 12, stderr: 'broken pipe' } })
    expect(() => upload(cut.m, title, cut.say)).toThrow('not sent whole')
    const other = machine({ '--checksum': '<fc........ resources/app/dist/a.js' })
    expect(() => upload(other.m, title, other.say)).toThrow('resources/app/dist/a.js')
    for (const { asked } of [cut, other])
      expect(asked.some((a) => a.text.includes('create-shortcut'))).toBe(false)
  })

  it('fails when Steam says no, or says nothing and does not list it', () => {
    const no = machine({ 'create-shortcut': '{"error":"not running"}' })
    expect(() => upload(no.m, title, no.say)).toThrow('not running')
    const quiet = machine({ 'list-shortcuts': '{"gameids":["Other"]}' })
    expect(() => upload(quiet.m, title, quiet.say)).toThrow('not in Steam')
  })

  it('reads only changed files out of what rsync lists', () => {
    expect(
      differences(
        [
          'sending incremental file list',
          'chrome_100_percent.pak',
          '.d..t...... ./',
          '<f+++++++++ new.js',
          '<f.st...... MyGame.exe',
          'cd+++++++++ locales/',
          '*deleting   old.js',
          '',
          'sent 1 bytes  received 2 bytes',
        ].join('\r\n'),
      ),
    ).toEqual([
      '<f+++++++++ new.js',
      '<f.st...... MyGame.exe',
      'cd+++++++++ locales/',
      '*deleting   old.js',
    ])
  })
})

describe('--look and --run', () => {
  it('looks without writing', () => {
    const { m, asked } = machine({ 'ls -l': 'MyGame.exe' })
    expect(look(m, title)).toEqual({ files: 'MyGame.exe', game: false, any: false })
    expect(asked.every((a) => /ssh\.exe.*(ls -l|pgrep)/.test(a.text))).toBe(true)
  })

  it('starts the title only when nothing is being played', () => {
    const free = machine()
    launch(free.m, title)
    expect(free.asked.at(-1)?.text).toContain('run-game gameid=MyGame')
    const busy = machine({ 'SteamLaunch AppId': 'yes' })
    expect(() => launch(busy.m, title)).toThrow('a game is running')
    expect(busy.asked).toHaveLength(1)
  })
})

describe('the command', () => {
  /** @param {string} cwd @param {string[]} args */
  const cli = (cwd, ...args) =>
    spawnSync(process.execPath, [BIN, 'steam-machine', ...args], {
      cwd,
      encoding: 'utf8',
      // A home and a key folder with nothing in them: it must never reach a real machine.
      env: { ...process.env, USERPROFILE: tmp, HOME: tmp, LOCALAPPDATA: path.join(tmp, 'empty') },
    })
  /** @param {string} name @param {string} config */
  const game = (name, config) => {
    const dir = path.join(tmp, name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}')
    fs.writeFileSync(path.join(dir, 'umm-dev.config.mjs'), `export default ${config}`)
    return dir
  }

  it('says what is missing', () => {
    const bare = cli(game('bare', '{}'))
    expect(bare.status).toBe(64)
    expect(bare.stderr).toContain('desktop.exe')
    const set = game('set', "{ desktop: { exe: 'out/MyGame.exe' } }")
    expect(cli(set, '--look', '--run').status).toBe(64)
    expect(cli(set, '--lok').status).toBe(64)
    const keyless = cli(set, '--look', '--at', '10.0.0.5')
    expect(keyless.status).toBe(1)
    expect(keyless.stderr).toContain('no key')
  })
})

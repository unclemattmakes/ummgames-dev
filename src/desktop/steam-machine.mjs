// @ts-check
/**
 * A packaged build on a Steam Machine or a Steam Deck that is paired with this PC in Valve's
 * SteamOS Devkit Client. It does what the client's Title Upload does, with the client's own rsync
 * and key and the scripts the client keeps on the machine:
 *
 *   1. make `~/devkit-game/<title>` there;
 *   2. send the build's folder into it, and compare every file by checksum;
 *   3. tell Steam about it, as a Windows game for Proton Stable, and ask Steam for its list.
 *
 * It writes in that folder, and Valve's own scripts write the title's settings files beside it.
 * Nothing else there is touched. See docs/desktop.md.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** @typedef {{ status: number | null, stdout: string, stderr: string, error?: Error }} Ran */
/** @typedef {(file: string, args: string[]) => Ran} Exec */
/** @typedef {import('./index.js').SteamMachine} SteamMachine */
/** @typedef {{ title: string, exe: string, build: string }} Title */

/** The settings the client writes for a Windows title that Proton Stable runs. */
export const PROTON = Object.freeze({
  steam_play: '1',
  steam_play_debug: '0',
  steam_play_debug_version: '2019',
  compat_tool: 'proton-stable',
})

const UTILS = '~/devkit-utils'

/** @type {Exec} */
const spawn = (file, args) =>
  spawnSync(file, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true })

/** One argument for the machine's shell. @param {string} s */
export const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`

/** `C:\a\b` as the client's Cygwin programs write it. @param {string} p */
export const cygwin = (p) =>
  p.replace(/^([A-Za-z]):/, (_, d) => `/cygdrive/${d.toLowerCase()}`).replaceAll('\\', '/')

/** Where the address is kept: one for this PC, whatever game asks. @param {string} [home] */
export const addressFile = (home = os.homedir()) => path.join(home, '.umm-dev', 'steam-machine.txt')

/**
 * The title, the exe's name and the build's folder, from the game's `desktop` config. Throws on a
 * title that is not a plain name: it becomes a folder on the machine that is made to match the
 * build, so it must never name another one.
 * @param {{ root: string, exe?: string, devkitTitle?: string }} cfg
 * @returns {Title}
 */
export function titleOf(cfg) {
  if (!cfg.exe) throw new Error('set desktop.exe in umm-dev.config.mjs')
  const file = path.resolve(cfg.root, cfg.exe)
  const exe = path.basename(file)
  const build = path.dirname(file)
  if (!/^[A-Za-z0-9].*\.exe$/i.test(exe))
    throw new Error(`desktop.exe must be an .exe whose name starts with a letter or digit: ${exe}`)
  if (build === path.resolve(cfg.root))
    throw new Error('desktop.exe is at the game root, so the whole game would be sent')
  const title = cfg.devkitTitle ?? exe.slice(0, -4)
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(title))
    throw new Error(
      `"${title}" cannot be a title: letters, digits, _ and - only. Set desktop.devkitTitle`,
    )
  return { title, exe, build }
}

/**
 * The paired machine. Throws when this PC has no key for one, or no address is known. The address
 * is remembered once the machine has answered at it.
 * @param {{ at?: string, home?: string, env?: NodeJS.ProcessEnv, exec?: Exec }} [options]
 * @returns {SteamMachine}
 */
export function steamMachine({ at, home, env = process.env, exec = spawn } = {}) {
  const file = addressFile(home)
  const known = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : ''
  const address = at ?? known
  if (!address) throw new Error('say where the machine is once: --at <its address>')
  if (!/^[A-Za-z0-9][\w.-]*$/.test(address)) throw new Error(`not an address: ${address}`)
  const key = path.join(env.LOCALAPPDATA ?? '', 'steamos-devkit/steamos-devkit/devkit_rsa')
  if (!env.LOCALAPPDATA || !fs.existsSync(key))
    throw new Error('no key: pair this PC in the SteamOS Devkit Client first (Windows only)')
  // The machine is known by its own key, whatever its address is that day, so another device that
  // took the address, or has the same host name, is refused.
  const options = [
    'BatchMode=yes',
    'IdentitiesOnly=yes',
    'ConnectTimeout=8',
    'StrictHostKeyChecking=accept-new',
    'HostKeyAlias=steam-machine',
  ].flatMap((o) => ['-o', o])
  const openssh = path.join(env.SystemRoot ?? 'C:/Windows', 'System32/OpenSSH')
  const host = `deck@${address}`

  /** @param {string} program @param {string[]} args */
  const ask = (program, args) => {
    const got = exec(path.join(openssh, program), args)
    if (got.status !== 0)
      throw new Error(
        `${(got.stderr || got.stdout || String(got.error ?? '')).trim()}\nThat did not work. Is the machine awake, in developer mode, at ${address}?`,
      )
    if (known !== address) {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, `${address}\n`)
    }
    return got.stdout.trim()
  }

  return {
    address,
    run: (command) => ask('ssh.exe', ['-i', key, ...options, host, command]),
    fetch(from, into) {
      fs.mkdirSync(into, { recursive: true })
      ask('scp.exe', ['-q', '-p', '-i', key, ...options, `${host}:${from}`, into])
    },
    sync(from, to, more = []) {
      const client = path.join(
        env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)',
        'Steam/steamapps/common/SteamOSDevkitClient/windows-client/cygroot/bin',
      )
      const rsync = path.join(client, 'rsync.exe')
      if (!fs.existsSync(rsync))
        throw new Error('no SteamOS Devkit Client. Steam has it: steam://install/943760')
      const hosts = path.join(env.USERPROFILE ?? os.homedir(), '.ssh/known_hosts')
      const shell = [
        quote(cygwin(path.join(client, 'ssh.exe'))),
        `-i ${quote(cygwin(key))}`,
        ...options,
        `-o UserKnownHostsFile=${quote(cygwin(hosts))}`,
      ].join(' ')
      // The client's own flags, with --delete so that nothing of an older build is left.
      return exec(rsync, [
        '-avz',
        '--chmod=Du=rwx,Dgo=rx,Fu=rwx,Fog=rx',
        '--delete',
        '--delete-delay',
        '-e',
        shell,
        ...more,
        `${cygwin(path.resolve(from))}/`,
        `${host}:${to}/`,
      ])
    },
  }
}

/** @param {SteamMachine} m @param {string} pattern */
const alive = (m, pattern) =>
  m.run(`pgrep -f ${quote(pattern)} > /dev/null && echo yes || echo no`) === 'yes'

/**
 * True when this game runs there, from any Steam entry. The brackets keep pgrep from finding its
 * own command line.
 * @param {SteamMachine} m
 * @param {string} exe
 */
export const gameRunning = (m, exe) =>
  alive(m, `[${exe[0]}]${exe.slice(1).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`)

/** True when Steam is running any game there. @param {SteamMachine} m */
export const anyRunning = (m) => alive(m, '[r]eaper SteamLaunch AppId=')

/**
 * What is there, changing nothing.
 * @param {SteamMachine} m
 * @param {Title} t
 */
export function look(m, { title, exe }) {
  const at = `~/devkit-game/${title}`
  const files = m.run(
    `ls -l --time-style=long-iso ${at}/${quote(exe)} ${at}-settings.json 2>/dev/null; cat ${at}-settings.json 2>/dev/null || true`,
  )
  return { files, game: gameRunning(m, exe), any: anyRunning(m) }
}

/**
 * Start the title. It takes over the machine's screen, so it throws while any game runs there.
 * @param {SteamMachine} m
 * @param {Title} t
 */
export function launch(m, { title }) {
  if (anyRunning(m)) throw new Error('a game is running on the machine. Close it there first')
  return m.run(`python3 ${UTILS}/steam-devkit-rpc run-game gameid=${title}`)
}

/** The files rsync's itemized list says are not the same there. @param {string} out */
export const differences = (out) =>
  out.split(/\r?\n/).filter((l) => /^(\*deleting|[<>ch][fdLDS]\S{7,}) /.test(l))

/**
 * Send the build, compare it and register it. Throws at the first step that fails, and before
 * anything is written while the game runs there.
 * @param {SteamMachine} m
 * @param {Title} t
 * @param {(line: string) => void} [log]
 */
export function upload(m, { title, exe, build }, log = console.log) {
  if (!fs.existsSync(path.join(build, exe)))
    throw new Error(`${path.join(build, exe)} is missing: package the game first`)
  if (gameRunning(m, exe))
    throw new Error('the game is running on the machine. Close it there first')
  const { directory } = JSON.parse(
    m.run(`python3 ${UTILS}/steamos-prepare-upload --gameid ${title}`),
  )
  // --delete follows, so the folder has to be the title's own.
  if (!/^\/[\w./-]+$/.test(directory) || !directory.endsWith(`/devkit-game/${title}`))
    throw new Error(`the machine named a folder that is not the title's: ${directory}`)

  log(`sending  ${build} -> ${directory}`)
  const sent = m.sync(build, directory)
  if (sent.status !== 0)
    throw new Error(
      `${(sent.stderr || sent.stdout || String(sent.error ?? '')).trim()}\nThe build was not sent whole. Run it again`,
    )
  log(sent.stdout.trim().split(/\r?\n/).slice(-2).join('\n'))

  const same = m.sync(build, directory, ['--checksum', '--dry-run', '--itemize-changes'])
  const wrong = differences(same.stdout)
  if (same.status !== 0 || wrong.length > 0)
    throw new Error(
      `not the same there:\n${wrong.join('\n') || same.stderr || String(same.error ?? '')}`,
    )
  log('compared every file there is the same as here')

  const parms = {
    gameid: title,
    directory,
    argv: [exe],
    env: {},
    settings: PROTON,
    force_appid: '',
    lepton_args: '',
  }
  const told = JSON.parse(
    m.run(`python3 ${UTILS}/steam-client-create-shortcut --parms ${quote(JSON.stringify(parms))}`),
  )
  if (told.error) throw new Error(`the files are there, but Steam did not take it: ${told.error}`)
  // Steam's yes is an empty one, so ask for its list.
  const titles = JSON.parse(m.run(`python3 ${UTILS}/steam-devkit-rpc list-shortcuts`))
  if (!titles.gameids?.includes(title))
    throw new Error('the files are there, but the title is not in Steam')
  log(`in Steam "Devkit Game: ${title}", for the account signed in on the machine`)
}

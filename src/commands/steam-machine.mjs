// @ts-check
/**
 * `umm-dev steam-machine [--look | --run] [--at <address>]`
 *
 * Puts a game's packaged Windows build on a paired Steam Machine or Deck. See docs/desktop.md.
 */
import { parseArgs } from 'node:util'
import { loadConfig } from '../config.mjs'
import { launch, look, steamMachine, titleOf, upload } from '../desktop/steam-machine.mjs'

export const describe =
  'put the packaged Windows build on a paired Steam Machine or Deck, over the network'

const HELP = `usage: umm-dev steam-machine [--look | --run] [--at <address>]

  With no option: send the packaged build to the machine, as Title Upload in Valve's SteamOS
  Devkit Client does. It goes to ~/devkit-game/<title>, which is made to match it (files an older
  build left there are deleted), every file is compared by checksum, and Steam lists it as
  "Devkit Game: <title>", run by Proton Stable. Refused while the game runs there.

    --look          say what is there, and whether it or any game is running. Changes nothing
    --run           start the title there. It takes over the machine's screen, so it is refused
                    while any game runs
    --at <address>  where the machine is: needed once, and when its address changes. Kept in
                    ~/.umm-dev/steam-machine.txt for every game on this PC, once it has answered

  settings come from the game's umm-dev.config.mjs:
    desktop: { exe, devkitTitle }

  Needs Windows, the SteamOS Devkit Client from Steam, and the machine paired in it.

exit: 0 done; 1 refused, or a step failed; 64 usage, or the config does not name a title`

/**
 * @param {string[]} argv
 * @param {{ cwd: string }} ctx
 */
export async function run(argv, ctx) {
  /** @type {{ values: { look?: boolean, run?: boolean, at?: string, help?: boolean } }} */
  let args
  try {
    args = parseArgs({
      args: argv,
      options: {
        look: { type: 'boolean' },
        run: { type: 'boolean' },
        at: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
    if (args.values.look && args.values.run) throw new Error('--look and --run: take one')
  } catch (e) {
    console.error(`umm-dev steam-machine: ${/** @type {Error} */ (e).message}\n\n${HELP}`)
    return 64
  }
  if (args.values.help) {
    console.log(HELP)
    return 0
  }
  /** @type {ReturnType<typeof titleOf>} */
  let title
  try {
    title = titleOf(
      /** @type {import('../desktop/index.js').DesktopConfig & { root: string }} */ (
        await loadConfig('desktop', {}, ctx.cwd)
      ),
    )
  } catch (e) {
    console.error(`umm-dev steam-machine: ${/** @type {Error} */ (e).message}`)
    return 64
  }
  try {
    const machine = steamMachine(args.values.at === undefined ? {} : { at: args.values.at })
    if (args.values.look) {
      const there = look(machine, title)
      console.log(there.files || `no "${title.title}" there yet`)
      console.log(`\n${title.exe} running: ${there.game ? 'yes' : 'no'}`)
      console.log(`any game running: ${there.any ? 'yes' : 'no'}`)
    } else if (args.values.run) console.log(launch(machine, title))
    else upload(machine, title)
    return 0
  } catch (e) {
    console.error(`umm-dev steam-machine: ${/** @type {Error} */ (e).message}`)
    return 1
  }
}

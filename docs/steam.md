# Steam: uploading a build with SteamPipe

`umm-dev steam upload` puts a game's packaged Windows build on Steam. It copies the build into a
work folder as one depot, writes the app and depot build scripts (VDF files), and runs Valve's
`steamcmd +run_app_build`. The Steam Deck runs the same Windows build through Proton, so there is
one depot. It is **linked**: it runs from `node_modules/@ummgames/dev`. The build itself comes
from the desktop shell ([desktop.md](desktop.md)).

**The ids and the account are never in a file.** The app id, the depot id and the build account
come from the environment, so a public repo, a log or a screenshot of the config gives nothing
away. The config holds only folders.

## Quick start

Package the game first (`electron-builder --win dir`, [desktop.md](desktop.md)), then try a dry
run. It needs the two ids from the Steamworks partner site:

```sh
STEAM_APPID=1234560 STEAM_DEPOT_WINDOWS=1234561 pnpm exec umm-dev steam upload --dry-run
```

```
staged   dist-electron/win-unpacked -> steam/content/windows
wrote    steam/scripts/app_build.vdf and depot_windows.vdf
dry run: steamcmd not run
```

Read `steam/scripts/app_build.vdf`. Then upload with the build account:

```sh
STEAM_APPID=1234560 STEAM_DEPOT_WINDOWS=1234561 STEAM_USERNAME=my_build_account pnpm exec umm-dev steam upload
```

The first time, steamcmd asks for the password and a Steam Guard code. The build then shows on
the app's Builds page in Steamworks, where you set it live on a branch.

Add the work folder to `.gitignore`: everything in it is made by the command.

```
/steam/
```

## `umm-dev steam upload`

```
umm-dev steam upload [--dry-run] [--bundle <dir>]
```

| Option | What it does |
|---|---|
| `--dry-run` | Stage the build and write both scripts, then stop before steamcmd. Needs the ids, not the account. |
| `--bundle <dir>` | The packaged build, from the game root. Default `steam.bundle`. |

| Environment | Required | What it is |
|---|---|---|
| `STEAM_APPID` | yes | The app id, a number. |
| `STEAM_DEPOT_WINDOWS` | yes | The Windows depot's id, a number (Steamworks, SteamPipe, Depots). |
| `STEAM_USERNAME` | for an upload | The build account: a Steam account of its own with permission to publish builds for the app, not a personal one. |
| `STEAM_PASSWORD` | no | Its password. Without it, steamcmd logs in on its own saved login (below). |
| `STEAM_CMD` | no | steamcmd's path. Default `<dir>/steamcmd/steamcmd.exe` (`steamcmd.sh` off Windows) when it is there, else `steamcmd` on the PATH. |
| `STEAM_SET_LIVE` | no | A branch to set live after the upload (`beta`). Default none: set it live on the partner site. Steam does not let a script set the default branch live. |
| `STEAM_PREVIEW` | no | `true` or `1`: a SteamPipe preview, which checks the scripts and the files and uploads nothing. |
| `BUILD_DESCRIPTION` | no | The build's description on the Builds page. Default `<version> (<short commit>)`, from package.json and git, with `+dirty` when the tree has changes. |

Exit codes: 0 uploaded, or staged on a dry run; 1 the bundle is missing, or steamcmd did not start
or failed; 64 usage, or an id or the account is missing, or an id is not a number.

### Config: `steam`

| Key | Type | Default | What it does |
|---|---|---|---|
| `bundle` | string | `'dist-electron/win-unpacked'` | The packaged Windows build, from the game root. |
| `dir` | string | `'steam'` | The work folder, from the game root. Gitignore it. |
| `exclude` | string[] | `['*.log', '*.tmp', '*.pdb']` | Files left out of the depot, as SteamPipe patterns. |

## Files

Under the work folder, each run replaces `content/` and `scripts/`:

| Path | What it is |
|---|---|
| `content/windows/` | A copy of the bundle: the depot's files, as players get them. |
| `scripts/app_build.vdf` | The app build: app id, description, branch, preview, and absolute paths to `content/` and `output/`. |
| `scripts/depot_windows.vdf` | The depot build: everything in `content/windows` at the depot's root, less `exclude`. |
| `output/` | steamcmd's logs and manifests. Kept between runs. |
| `steamcmd/` | Optional: a steamcmd of the game's own, found before the PATH. |

The app build, with ids from the environment:

```
"AppBuild"
{
	"AppID"		"1234560"
	"Desc"		"0.3.0 (a1b2c3d)"
	"SetLive"	""
	"Preview"	"0"
	"ContentRoot"	"C:/games/my-game/steam/content"
	"BuildOutput"	"C:/games/my-game/steam/output"
	"Depots"
	{
		"1234561"	"depot_windows.vdf"
	}
}
```

## How it works

- **The scripts are made, not kept.** The command writes both VDF files from code on every run,
  so no game keeps a template, and a fix here reaches every game.
- **Paths are absolute.** steamcmd resolves a relative path against the script's own folder; the
  content root and the log folder are written in full, with forward slashes, which steamcmd takes
  on Windows too. The depot's local path is `windows\*` on Windows.
- **Strings are escaped.** A `"` or `\` in the description is escaped, and a line break becomes a
  space, so no value can end a VDF string early.
- **steamcmd runs without a shell**, so a password with a shell's special characters reaches it
  as it is. The command never prints the password.
- **The login.** With `STEAM_PASSWORD`, steamcmd logs in with it; the password is on steamcmd's
  command line, where other programs on the machine can see it. Without it, steamcmd uses the
  login it saved the last time someone logged in by hand (`steamcmd +login <account>`, then the
  Steam Guard code). That saved login is the better way on a machine of your own, and the only way
  on CI, where nobody can type a code: log in once on a trusted machine, then give CI steamcmd's
  `config/config.vdf` as a secret.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `set STEAM_APPID and STEAM_DEPOT_WINDOWS` | Set both, from the Steamworks partner site. |
| `STEAM_APPID is "<...>", not a number` | A placeholder is still set. Ids are all digits. |
| `... is not there: package the game first` | Run the game's package script, or point `--bundle` at the build. |
| `steamcmd did not start` | steamcmd is not installed. Install it, put it in `<dir>/steamcmd/`, or set `STEAM_CMD`. |
| steamcmd asks for a Steam Guard code and waits | It has no saved login. Log in once by hand: `steamcmd +login <account>`. |
| `steamcmd exited <n>` | Read the newest log in `<dir>/output`. A wrong depot id, or an account without publish permission, are the usual causes. |
| The build is on Steam but players do not get it | No branch is live. Set it live on the Builds page, or upload with `STEAM_SET_LIVE` for a branch other than the default. |

## For agents

- An upload is public and cannot be taken back: ask the developer before running one. A dry run
  is safe, and needs no account.
- Never write an app id, depot id, account or password into a tracked file, a log or a commit.
  Read them from the environment.
- Run `steam upload` from a clean worktree at the commit being shipped, so the description's
  commit is the one players get. `+dirty` in the description means it was not.

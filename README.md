# FYAISA
## (Pronounced Fie-eye-sha, and stands for "F**k You Amazon, I'm Sideloading Anyways")
The one-stop homebrew shop for Vega OS devices.

With a CLI for installing, an auto-starting ElevSH background service, and an on-device TV app.
Designed by **aaronYTDev**. Oh, and **Madrinth**.

---

Amazon blocks APK sideloading on the newer sticks (Fire TV Stick 4K Select,
Fire TV Stick HD, Fire TV Stick 4K) and offers no app store for sideloaded
code. Vega does have a real SDK and an official Developer Mode though, and
FYAISA uses that: a catalog of Vega homebrew you can build and install on
your own Fire TV.

```
FYAISA/
├── catalog.json              # the hub index, every app registers here
├── fyaisa                    # host CLI: setup / service / remap / list / search / build / install / connect
├── apps/
│   ├── README.md             # the app format (contract for contributors)
│   ├── ambient/              # VegaClock, living-room clock, focus timer & OLED screensaver
│   ├── blockdrop/            # BlockDrop, offline falling-block puzzle game
│   ├── cinevega/             # Cinevega, TMDB + VidSrc streaming app
│   ├── doom/                 # DOOM shareware, compiled to WebAssembly
│   ├── fileexplorer/         # ElevSH Files, a D-pad file browser over ElevSH
│   ├── g2048/                # 2048, offline sliding-tile puzzle
│   ├── neonbreak/            # NeonBreak, offline 60fps brick breaker arcade game
│   ├── smb/                  # Super Mario Bros: NES emulator (jsnes) in a WebView
│   ├── snake/                # Google Snake, Google's snake arcade game in a WebView
│   ├── tvtimer/              # TV Timer, offline stopwatch + countdown
│   └── vegatube/             # reference app: VegaTube (ad-free YouTube)
├── bridge/
│   ├── bridge.js             # ElevSH bridge: pairing + installs + remapping + access gate
│   └── README.md             # bridge API + security model
├── docs/
│   └── HOMEBREW.md           # developer guide: Vega CLI, pairing, platform gotchas
├── icons/                    # launcher icon art (SVG/PNG sources; each app ships its PNG)
├── installer/                # the FYAISA app (on-device catalog browser)
└── scripts/
    ├── setup.sh              # one-command guided setup + background service installer
    └── install-hub.sh        # build + install the hub app itself
```

## One-command setup (New in v2.1.0)

Instead of manually starting `fyaisa connect --lan` every time you want to install an app from your couch, run the guided setup once:

```bash
git clone https://github.com/AaronYTDev/FYAISA
cd FYAISA
./fyaisa setup
```

`./fyaisa setup` checks your Vega SDK, builds and installs the FYAISA hub onto your Fire TV, and optionally registers ElevSH as a user background service (`systemd --user` on Linux, `launchd` on macOS). Once installed as a service, the FYAISA TV app auto-discovers your PC on boot and pairs automatically without typing IPs or 6-digit codes.

You can manage the background daemon at any time:

```bash
./fyaisa service install
./fyaisa service status
./fyaisa service uninstall
```

## Quick start (manual CLI)

```bash
./fyaisa list                      # what's available
./fyaisa devices                   # Fire TVs visible to the Vega CLI
./fyaisa install app.vegatube.main
./scripts/install-hub.sh           # build and install the hub app itself
```

Prerequisites: the [Vega SDK](https://developer.amazon.com/docs/vega/latest/install-vega-sdk.html)
(Node 20+), and Developer Mode enabled on your Fire TV.

## Remapping Fire TV remote buttons (`fyaisa remap`)

Fire TV remotes have dedicated hardware app buttons (YouTube, Netflix, Disney+, Paramount+, Spotify, Amazon Music) that launch hardcoded package IDs. FYAISA v2.1.0 can build any catalog app under a target button's package ID so pressing that physical remote button opens your homebrew app instead:

```bash
./fyaisa remap app.vegatube.main --to youtube
./fyaisa remap app.cinevega.main --to netflix
```

Or do it right from the couch inside the FYAISA TV app: open **Remote Buttons** in the top navigation bar, pick a remote shortcut button, and choose which FYAISA app should launch when you press it.

## How installing works

A Vega OS app cannot install other `.vpkg` packages locally on the stick by itself because package management is host-side only (`vega device install-app`).

So the project is split in two:

| Piece | Where | What it does |
| --- | --- | --- |
| `fyaisa` CLI / service | your computer | Fetches the catalog, builds the app from source, installs it on the stick |
| FYAISA app | your Fire TV | Browses the catalog, shows details, remaps remote buttons, and triggers installs |

With `fyaisa service install`, the bridge runs quietly in the background on your PC and sets up the reverse discovery tunnel automatically, so the TV app feels self-contained from the couch.

## Manual pairing with your PC (`fyaisa connect`)

If you prefer not to run the background service, you can run the bridge on demand:

```bash
./fyaisa connect --lan
```

```
  FYAISA bridge listening
    bind      0.0.0.0:47821
    reachable http://192.168.12.102:47821
```

Stop the bridge from any terminal when you're done:

```bash
./fyaisa disconnect
```

On the TV, open **FYAISA -> ElevSH** and press **Discover on Fire TV** (or enter the IP if needed). If the hub is the first app connecting over the local discovery tunnel, it pairs automatically.

### Power tools

Once you're paired, the **ElevSH** screen includes a **Power tools** panel:

- **Open any app**: every component installed on the Fire TV, system and hidden
  ones included. Tap one to `launch-app` it.
- **Running apps**: what's live right now, with tap-to-stop
  (`terminate-app`).
- **De-bloater**: batch-disable preinstalled bloatware packages you never use.
- **Run a command**: a D-pad terminal for `vega device run-cmd` using the bridge's safe allowlist.
- **Device info**: the JSON `vega device info` prints.
- **Reboot Fire TV**: restarts the stick (two taps to confirm).

## Add your own app

Apps are ordinary Vega projects. The format is documented in
[`apps/README.md`](apps/README.md), and `apps/vegatube` is the reference
implementation: copy it, change `manifest.toml` + `package.json`, register
the entry in `catalog.json`, open a PR.

For building homebrew on Vega OS (Vega CLI setup, pairing the TV app, and
the platform gotchas around AsyncStorage, the app sandbox, TV focus and
log-stream quirks), see [`docs/HOMEBREW.md`](docs/HOMEBREW.md).

## Status

| Component | State |
| --- | --- |
| `fyaisa` CLI | setup / service / remap / list / search / info / install / update / uninstall / devices / connect / approve |
| `fyaisa connect` bridge (ElevSH) | auto-discovery, auto-approve for first hub, token auth, remote button remapping, installs, `POST /vega`, `GET /status` |
| Catalog | `catalog.json` schema v1, served from this repo |
| FYAISA app (v2.1.0) | 4-step interactive first-time tutorial, category filters (All / Media / Games / Tools / Installed), Remote Button Remapper screen, live ElevSH status badge, 13 themes, and Power tools |
| Apps | `app.fyaisa.hub.main` (FYAISA Hub), `app.vegatube.main` (VegaTube v1.4.0), `app.cinevega.main` (Cinevega v1.0.5), `app.fyaisa.blockdrop.main` (BlockDrop), `app.fyaisa.neonbreak.main` (NeonBreak), `app.fyaisa.ambient.main` (VegaClock), `app.fyaisa.g2048.main` (2048 v1.1.0), `app.tvtimer.main` (TV Timer v1.1.0), `app.fyaisa.files.main` (ElevSH Files), `app.snake.main` (Google Snake), `app.doom.main` (DOOM Shareware), and `app.smb.main` (Super Mario Bros) |

## Not affiliated with Amazon or Google

FYAISA is a community project using Amazon's official developer tools. Installing
software onto your own device is your call. Respect Amazon's and Google's terms,
and the licenses of the apps you install.

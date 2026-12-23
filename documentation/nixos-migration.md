# NixOS Migration Plan

Status: proposed, awaiting approval
Scope: replace Ubuntu provisioning with NixOS

## Decision Summary

| Area | Decision |
| --- | --- |
| Platform | NixOS only |
| Architecture | `x86_64-linux` only |
| Profiles | `desktop` and `server`, both first-class |
| Username | `hursh` |
| Hostnames | `desktop` and `server` |
| System config | Flake plus NixOS modules |
| User config | Home Manager as a NixOS module |
| Package source | nixpkgs |
| Provisioning scripts | Small shell script only |
| Install flow | NixOS ISO, then `nixos-rebuild` |
| Secrets | Manual 1Password sign-in; none in git |

## Approval Notes

- Use current stable nixpkgs at implementation time.
- Pin nixpkgs and Home Manager in `flake.lock`.
- Default bootloader: UEFI with systemd-boot.
- Server enables OpenSSH with key authentication.
- Garbage collection runs weekly with 30-day retention.
- Unfree packages: 1Password only.

## Goals

- Provision both profiles declaratively with NixOS.
- Keep the useful workflows:
  - GNOME desktop
  - Brave managed policies
  - 1Password and GitHub authentication
  - Docker
  - Zed
  - Dotfiles, skills, fonts, wallpapers
- Remove Ubuntu-only machinery.
- Use one clear owner for each setting.
- Split work cleanly for parallel subagents.

## Non-goals

- No Ubuntu support after migration.
- No ARM support.
- No full desktop parity.
- No secrets manager such as sops-nix or agenix.
- No automated NixOS installer in the first pass.
- No cleanup of arbitrary user data such as browser caches.
- No Bun-based provisioning scripts.
- No full `doctor` command replacement.

## Current Baseline

The current repo has four layers.

| Layer | Current files | Role |
| --- | --- | --- |
| Bootstrap | `bootstrap.sh` | Installs prerequisites and mise |
| Machine config | `mise/*.toml` | Apt packages, services, hooks, dotfiles |
| Runtime scripts | `provisioning/source/**/*.ts` | GNOME, Brave, auth, doctor, cleanup |
| User assets | `provisioning/dotfiles/**`, `provisioning/policies/**` | Dotfiles, fonts, policies, skills |
| Development | `development/**`, `.github/**` | Unit tests, Docker, Multipass, libvirt |

Current behavior worth preserving or adapting:

- `mise bootstrap` installs apt packages and enables Docker.
- `mise bootstrap` adds `hursh`-style current user to the Docker group.
- `gnome-settings.ts` applies many gsettings values.
- `brave-settings.ts` edits Brave profile preferences.
- `setup-authentication.ts` uses 1Password for GitHub and desktop SSH keys.
- `doctor.ts` checks mise bootstrap state and desktop state.
- `cleanup.ts` removes Ubuntu packages, snaps, and old files.
- Dotfiles and policies live under `provisioning/`.

## Target Repository Layout

```text
flake.nix
flake.lock
hosts/
  desktop/hardware-configuration.nix
  server/hardware-configuration.nix
nix/
  lib/mk-system.nix
  packages/
    comic-code.nix
    nerd-font-symbols.nix
  checks.nix
  tests/
    server-vm.nix
nixos/
  common.nix
  desktop.nix
  server.nix
  modules/
    docker.nix
    nix-gc.nix
    one-password-cli.nix
  desktop/
    gnome.nix
    fonts.nix
    brave.nix
    zed.nix
    one-password.nix
home/
  common.nix
  desktop.nix
  modules/
    bash.nix
  desktop/
    dconf.nix
    zed.nix
    ssh.nix
    wallpapers.nix
provisioning/
  dotfiles/
  policies/
  source/scripts/setup-authentication.sh
development/
  mise/config.toml
documentation/
  nixos-migration.md
  usage.md
  development.md
  ideas.md
README.md
AGENTS.md
```

Removed paths after migration:

- `bootstrap.sh`
- `mise/`
- `provisioning/source/scripts/*.ts`
- `provisioning/source/modules/`
- `development/Dockerfile`
- Ubuntu VM and Multipass scripts
- Obsolete tests and documentation for removed scripts

## Flake Contract

### Inputs

- `nixpkgs`: current stable NixOS channel at implementation time.
- `home-manager`: matching release; `nixpkgs` follows the same input.

Pin both inputs in `flake.lock`.

### Outputs

- `nixosConfigurations.desktop`
- `nixosConfigurations.server`
- `checks.x86_64-linux.server-vm`
- Check that both configurations evaluate.
- Optional `formatter.x86_64-linux` and dev shell for Nix tools.

### Fixed Parameters

- System: `x86_64-linux`
- Username: `hursh`
- Desktop hostname: `desktop`
- Server hostname: `server`

### `nix/lib/mk-system.nix`

A small helper function should accept:

- flake inputs
- profile name (`desktop` or `server`)
- hostname
- username

It should assemble:

- `nixos/common.nix`
- `nixos/${profile}.nix`
- `hosts/${profile}/hardware-configuration.nix`
- Home Manager NixOS module
- Home Manager config for the user:
  - `home/desktop.nix` for desktop
  - `home/common.nix` for server

It should pass `username`, `hostName`, and `profile` through `specialArgs`.

### Host Files

- Commit a template `hardware-configuration.nix` for each profile.
- Replace templates with `nixos-generate-config` output per real machine.
- Assume UEFI and systemd-boot unless a host needs otherwise.
- Keep disk encryption out of scope unless added to a host file later.

### Nix Settings

- Enable `nix-command` and `flakes`.
- Permit unfree 1Password packages only.
- Configure weekly automatic garbage collection.
- Delete old generations older than 30 days.

## NixOS Modules

### `nixos/common.nix`

Responsibilities:

- Set `i18n.defaultLocale = "en_US.UTF-8"`.
- Set `system.stateVersion` to the pinned release.
- Declare user `hursh`:
  - normal user
  - groups: `wheel`, `docker`
  - password stays unset in git
- Set hostname from `hostName`.
- Enable SSH client support.
- Install small common tools:
  - `git`
  - `git-lfs`
  - `curl`
  - `unzip`
  - `xz`
  - `cacert` if needed
- Import common modules:
  - `modules/docker.nix`
  - `modules/nix-gc.nix`
  - `modules/one-password-cli.nix`

### `nixos/modules/docker.nix`

- Enable `virtualisation.docker.enable`.
- Add `hursh` to the `docker` group.
- Document that group changes need a new login.

### `nixos/modules/nix-gc.nix`

- Enable automatic garbage collection.
- Enable flakes and `nix-command`.
- Keep store settings minimal.

### `nixos/modules/one-password-cli.nix`

- Enable `programs._1password.enable`.
- This provides a wrapped `op` binary on NixOS.

### `nixos/server.nix`

Responsibilities:

- Import common modules through `common.nix`.
- Enable OpenSSH for remote access.
- Use key-based authentication.
- Allow SSH through the firewall.
- No desktop packages or services.

### `nixos/desktop.nix`

Responsibilities:

- Import:
  - `desktop/gnome.nix`
  - `desktop/fonts.nix`
  - `desktop/brave.nix`
  - `desktop/zed.nix`
  - `desktop/one-password.nix`
- Include no desktop-only policy outside the agreed modules.

### `nixos/desktop/gnome.nix`

- Enable GNOME and GDM using current nixpkgs option names.
- Enable dconf support.
- Install GNOME extensions:
  - `dash-to-dock`
  - `ding`
- Install `hydrapaper`.
- Install `yaru-theme`.
- Do not replicate Ubuntu default app cleanup.
- Check option names against the pinned nixpkgs release.

### `nixos/desktop/fonts.nix`

- System fonts:
  - `pkgs.ubuntu-sans`
  - local Comic Code package
  - local Nerd Font Symbols package
- Build local font packages from:
  - `provisioning/dotfiles/desktop/.local/share/fonts/comic-code`
  - `provisioning/dotfiles/desktop/.local/share/fonts/nerd-fonts-symbols`
- Preserve family names:
  - `Comic Code Ligatures`
  - `Nerd Font Symbols`
  - `Ubuntu Sans`

### `nixos/desktop/brave.nix`

- Install `pkgs.brave`.
- Deploy managed policies through `environment.etc`:
  - `brave/policies/managed/mise.json`
  - `brave/policies/managed/mise-extensions.json`
- Source files stay under `provisioning/policies/`.

### `nixos/desktop/zed.nix`

- Install `pkgs.zed-editor`.
- Do not rewrite desktop entries.
- Accept nixpkgs version lag.
- Keep Zed config in Home Manager.

### `nixos/desktop/one-password.nix`

- Enable `programs._1password-gui.enable`.
- Add `hursh` to `polkitPolicyOwners`.
- Browser integration includes Brave by default.

## Home Manager Modules

### `home/common.nix`

- Set `home.stateVersion` to match the release.
- Install common user tools:

- `gh`
- `fzf`
- `zoxide`
- `oh-my-posh`
- `blesh`
- `mise`

Place unchanged common files with Home Manager:

- `.gitconfig`
- `.blerc`
- `.config/oh-my-posh/oh-my-posh.toml`
- `.agents/skills`

Remove these files from dotfiles:

- `.bashrc` because Home Manager generates it
- `.config/mise/config.toml` because Nix owns tools

### `home/modules/bash.nix`

- Enable `programs.bash`.
- Enable completion through Home Manager.
- Set history options and useful aliases.
- Initialize:
  - ble.sh from nixpkgs
  - oh-my-posh with the tracked config
  - zoxide
  - fzf
- Keep `~/.local/bin` if still useful.
- Do not call `gsettings`.
- Do not activate mise globally.

### `home/desktop.nix`

- Import `home/common.nix`.
- Import desktop user modules:
  - `desktop/dconf.nix`
  - `desktop/zed.nix`
  - `desktop/ssh.nix`
  - `desktop/wallpapers.nix`

### `home/desktop/dconf.nix`

Port relevant `gnome-settings.ts` values to Home Manager `dconf.settings`.

Cover these areas:

- interface and color scheme
- fonts and theme
- wallpaper URIs and zoom
- input sources and `caps:swapescape`
- shell favorites
- dock settings
- touchpad and mouse
- window manager preferences
- mutter settings
- session, screensaver, calendar, notifications, sound
- ding settings

Do not set keys whose schema is absent.

### `home/desktop/zed.nix`

Place tracked Zed files:

- `~/.config/zed/settings.json`
- `~/.config/zed/keymap.json`
- `~/.config/zed/AGENTS.md`

Source files stay under `provisioning/dotfiles/desktop/.config/zed`.

### `home/desktop/ssh.nix`

- Place `~/.ssh/config` from tracked desktop dotfiles.
- Ensure `~/.ssh` stays mode `0700`.
- Config still points to `~/.1password/agent.sock`.

### `home/desktop/wallpapers.nix`

- Place tracked wallpapers under `~/.local/share/backgrounds`.
- Keep both tracked wallpaper files.
- Point dconf URIs at the placed paths.

## Authentication Script

Replace `setup-authentication.ts` with:

`provisioning/source/scripts/setup-authentication.sh`

Contract:

```text
Usage: setup-authentication.sh <desktop|server> [op-reference]
```

Defaults:

- Reference: `op://Personal/GitHub/token`
- Vault: `Personal`
- Key title: `provision-personal`
- Env overrides:
  - `GITHUB_TOKEN_REFERENCE`
  - `SSH_KEY_VAULT`

Behavior:

- Require `op`, `gh`, and `ssh-add`.
- Check sign-in with `op vault list`.
- Print manual sign-in steps when signed out.
- Sign in GitHub:
  - `op read <reference>`
  - `gh auth login --with-token`
  - `gh auth setup-git`
  - `gh auth status`
- Desktop only:
  - ensure SSH key item exists in 1Password
  - create Ed25519 key item when missing
  - check `~/.1password/agent.sock`
  - check agent keys with `ssh-add -l`
- Server only:
  - GitHub sign-in only
  - no key creation or agent checks
- Use plain shell output; no Bun renderer.
- Exit nonzero on failures; warnings do not fail.
- Keep secrets out of logs and git.

Delete all TypeScript files under `provisioning/source/`.

## Removed or Changed Features

| Before | After | Why |
| --- | --- | --- |
| apt packages | nixpkgs | no apt on NixOS |
| apt repos | dropped | no apt sources |
| `bootstrap.sh` | NixOS ISO plus rebuild | cannot self-install |
| `mise bootstrap` | NixOS modules | declarative system state |
| `cleanup.ts` | dropped | no Ubuntu leftovers |
| Docker hooks | NixOS module | declarative service and group |
| `gnome-settings.ts` | dconf settings | declarative user config |
| `brave-settings.ts` | manual only | mutable app state |
| `zed-desktop-entry.ts` | dropped | package provides launcher |
| Zed pin 1.30.2 | nixpkgs Zed | version lag accepted |
| `doctor.ts` | dropped or tiny shell helper | Nix checks cover system |
| 1Password apt cleanup | dropped | no apt |
| `MISE_ENV` profile selection | flake outputs | NixOS selects config |
| Ubuntu VM harnesses | NixOS VM tests | harnesses targeted Ubuntu |

## Docker Details

The original Docker hooks were:

- `usermod --append --groups docker "$(id -un)"`
- `bootstrap.services.docker` enabled and started Docker

On NixOS:

- `virtualisation.docker.enable` handles the service.
- `users.users.hursh.extraGroups` includes `docker`.
- Relogin is still needed after group changes.

## Cleanup Details

NixOS removes unwanted system packages through config changes.

- Remove a package in config.
- Run `nixos-rebuild switch`.
- The active system drops it.
- Old generations keep old Nix store files for rollback.
- Garbage collection removes unused files.
- Nix does not clean browser data, caches, or Docker images.
- Reused home directories may keep old files.

Therefore `cleanup.ts` is dropped.

## Development and Validation

### Development Tooling

- Remove Ubuntu-specific scripts:
  - `install-dependencies.ts`
  - `test-integration.ts`
  - `test-end-to-end.ts`
  - `development/Dockerfile`
- Remove obsolete tests for deleted provisioning code.
- Remove Bun tooling if no TypeScript remains.
- Keep `development/mise/config.toml` as the task entry point.
- Tasks should call Nix commands:
  - format checks with `nixfmt`
  - lint checks for shell with `shellcheck`
  - config checks with `nix flake check`
  - server VM test through flake checks
  - desktop VM build through `nixos-rebuild build-vm`

### NixOS Server VM Test

Add `nix/tests/server-vm.nix` using `nixosTest`.

Assertions:

- machine boots
- hostname is `server`
- user `hursh` exists
- Docker service is active
- `docker` group includes `hursh`
- `git` and `op` are available
- auth script is executable
- Home Manager dotfiles exist
- desktop packages are absent

### Desktop Validation

- `nixos-rebuild build-vm --flake .#desktop`
- Boot the VM and check manually:
  - GNOME session works
  - wallpaper and theme appear
  - fonts render
  - Brave policies are present
  - Zed launches
  - 1Password GUI and CLI work after sign-in
  - SSH agent socket appears
  - dotfiles and skills exist

### CI

Update `.github/workflows/continuous-integration.yml`:

- Install Nix with flake support.
- Evaluate both NixOS configurations.
- Run format and shell lint checks.
- Run `nix flake check`.
- Build and run server VM test.
- Keep desktop desktop build manual because it is heavy.

## Parallel Work Plan

### Branch and Worktree Model

The plan branch is a stable base:

- Base branch: `plan/nixos-migration`
- Contains this document only.

After approval, use an integration branch:

- Integration branch: `nixos/migration`
- Created from `plan/nixos-migration`
- Receives one small skeleton commit first.

The skeleton commit must:

- Create `flake.nix` with fixed imports.
- Create exact stub files for every path in this plan.
- Create host `hardware-configuration.nix` templates.
- Keep legacy files until their owner removes them.
- Avoid implementation work beyond wiring and stubs.

Then create one worktree per work package, all from the skeleton commit:

```bash
git worktree add ../provision-worktrees/<name> -b work/<name> nixos/migration
```

Worktrees live outside the repo in `../provision-worktrees/`.

Each subagent:

- Works only in its assigned worktree and branch.
- Owns only its listed files.
- Never edits another package's files.
- Commits changes to its branch.
- Reports validation performed.
- Does not spawn nested subagents.

The integrator:

- Merges `work/<name>` branches into `nixos/migration`.
- Resolves only interface or wiring issues.
- Runs full validation after merges.
- Removes worktrees after merge.
- Keeps the final diff free of secrets.

### Work Packages

| Package | Branch | Owns |
| --- | --- | --- |
| Integration | `nixos/migration` | Skeleton, merges, final checks |
| Core platform | `work/core` | `flake.nix`, `flake.lock`, `nix/lib/mk-system.nix`, `nixos/common.nix`, `nixos/server.nix`, `nixos/modules/`, `hosts/`, removes `bootstrap.sh`, removes `mise/` |
| Home base | `work/home-base` | `home/common.nix`, `home/modules/bash.nix`, removes `.bashrc` and mise user config |
| Desktop system | `work/desktop-system` | `nixos/desktop.nix`, `nixos/desktop/gnome.nix`, `nixos/desktop/fonts.nix`, `nix/packages/` |
| Desktop apps | `work/desktop-apps` | `nixos/desktop/brave.nix`, `nixos/desktop/zed.nix`, `nixos/desktop/one-password.nix` |
| Desktop user | `work/desktop-user` | `home/desktop.nix`, `home/desktop/dconf.nix`, `home/desktop/zed.nix`, `home/desktop/ssh.nix`, `home/desktop/wallpapers.nix` |
| Auth script | `work/auth-script` | `provisioning/source/`, writes shell script, removes TypeScript |
| Dev and CI | `work/dev-ci` | `development/`, `.github/`, `nix/checks.nix`, `nix/tests/` |
| Docs and rules | `work/docs` | `README.md`, `documentation/`, `AGENTS.md`, removes terminal style doc |

### Interface Rules

- `flake.nix` always imports the exact paths listed in this plan.
- Desktop modules live only in `nixos/desktop/`.
- Desktop user modules live only in `home/desktop/`.
- Common system modules live only in `nixos/modules/`.
- `nixos/desktop.nix` imports all five desktop modules.
- `home/desktop.nix` imports `home/common.nix` and all desktop user modules.
- Shared parameter names:
  - `username`
  - `hostName`
  - `profile`
- Default username and hostnames stay exactly:
  - `hursh`
  - `desktop`
  - `server`

If a package needs a change outside its scope, it must report the request to the integrator. It must not edit the other path.

### Merge Order

Suggested order:

1. Core platform
2. Home base
3. Desktop system
4. Desktop apps
5. Desktop user
6. Auth script
7. Dev and CI
8. Docs and rules

Because most paths are disjoint, later merges should be small. Re-run validation after all merges.

### Acceptance Gates

- Both NixOS configurations evaluate.
- No apt, snap, or `mise bootstrap` config remains.
- No Bun code remains under `provisioning/`.
- `setup-authentication.sh` passes shell syntax and lint checks.
- Server VM test passes.
- Desktop VM builds.
- Manual desktop checklist passes.
- No secrets are committed.
- Docs and `AGENTS.md` match final layout.

## Risks and Open Notes

- NixOS GNOME option names change between releases.
- Verify extension and dconf schemas on the pinned nixpkgs release.
- Yaru sage variant must be checked in `pkgs.yaru-theme`.
- nixpkgs Zed may be older than 1.30.2.
- 1Password packages are unfree.
- Hardware files must be replaced on real machines.
- Reused home directories keep old app data.
- NixOS builds desktop closures with many downloads.
- OpenSSH is enabled for the server profile.
- UEFI with systemd-boot is the default boot assumption.

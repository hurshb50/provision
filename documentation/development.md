# Development

Machine configuration lives in `system/`.
Development tooling lives in `development/`.
System configuration uses flakes and NixOS modules.
User configuration uses Home Manager.

## Prerequisites

Use a NixOS host with flakes enabled.
On non-NixOS hosts, `install-dependencies` installs nix-portable.
nix-portable supports `x86_64-linux` only.
End-to-end tests work with Nix or nix-portable.
Desktop end-to-end tests need a graphical session.
Virtual machine tests need hardware virtualization support.
Development tasks use Bun through `mise`.
`install-dependencies` builds the QEMU and OVMF packages used by installer VM tests through Nix.
Install dependencies once:

```bash
mise -C development run install-dependencies
```

## Tasks

Run development commands from `development/`:

```bash
mise -C development run format-check
mise -C development run lint-check
mise -C development run type-check
mise -C development run test-unit
```

Task summary:

- `install-dependencies`: install Bun dependencies, Nix fallback, and VM dependencies
- `format-check`: check TypeScript formatting
- `format-fix`: apply TypeScript formatting
- `lint-check`: check TypeScript lint
- `lint-fix`: fix TypeScript lint issues
- `type-check`: check TypeScript types
- `test-unit`: run unit tests
- `test-integration`: run flake evaluation and virtual machine tests
- `test-end-to-end`: run a manual checklist or installer check in a virtual machine

## Test levels

Unit tests run in Bun with no Nix evaluation.
Integration tests evaluate the flake and build NixOS virtual machine tests.
End-to-end tests boot a disposable virtual machine for manual checks.

## Unit tests

Unit tests live in `development/source/tests/unit`.
They cover:

- shared Bun helpers
- the authentication script
- the installer script and helpers
- installer VM helpers
- Vivaldi preferences
- repository layout and migration rules
- end-to-end helper functions

Run them with:

```bash
mise -C development run test-unit
```

## Integration tests

Integration tests live in `development/source/scripts/test-integration.ts`.
They run `nix flake check --no-build ./system` and selected virtual machine tests.

```bash
mise -C development run test-integration -- server
mise -C development run test-integration -- desktop
mise -C development run test-integration -- all
```

The server virtual machine test lives in `system/source/tests/server-virtual-machine.nix`.
The desktop virtual machine test lives in `system/source/tests/desktop-virtual-machine.nix`.
Both boot NixOS and check system state.

The server virtual machine test checks:

- the system boots
- hostname is `server`
- user `hursh` exists
- Docker is active
- `hursh` is in the `docker` group
- `git`, `op`, and `bun` are available
- the auth script runs with Bun
- Home Manager dotfiles exist
- desktop packages are absent

The desktop virtual machine test checks:

- the system boots
- hostname is `desktop`
- Hyprland and desktop tools are installed
- launcher entries use generic names
- Vivaldi policies and preferences exist
- Bluetooth and NetworkManager are enabled
- fonts resolve
- Home Manager dotfiles exist
- desktop shells export `SSH_AUTH_SOCK`
- GTK settings and dconf database exist

Keep desktop virtual machine builds selective and manual in CI.

## Installer test

The installer flow is the `installer` subcommand of `test-end-to-end`.
The command boots the NixOS 26.11 minimal ISO in a UEFI VM.
It creates a disposable 60 GiB disk under `~/.cache/provision`, caches the ISO there, and uses user-mode networking.
QEMU and OVMF come from the pinned system flake rather than host packages.
Requirements:

- `install-dependencies` run so QEMU and OVMF are available through Nix
- `curl` and `git`
- KVM access
- a graphical session

Run one profile:

```bash
mise -C development run test-end-to-end -- installer desktop
mise -C development run test-end-to-end -- installer server
```

In the VM, run `sudo -i`, enable flakes with `export NIX_CONFIG='experimental-features = nix-command flakes'`, set `flake='git+https://github.com/hurshb50/provision?dir=system'`, then run `nix run "$flake#install" -- desktop` or the server equivalent.
After the installer completes, run `sudo reboot` in the VM.
QEMU exits; press Enter on the host to boot the installed disk.
Shut down the installed VM to finish, and the disposable disk is removed.
The VM fetches the installer from GitHub, so commit and push installer changes first.

## End-to-end test

End-to-end tests live in `development/source/scripts/test-end-to-end.ts`.
They boot a disposable virtual machine from the current working tree.
Requirements:

- a clean git working tree, unless `PROVISION_ALLOW_DIRTY=1` is set
- Nix with flakes
- virtualization support
- a graphical session for desktop virtual machines

Run one profile:

```bash
mise -C development run test-end-to-end -- checklist server
mise -C development run test-end-to-end -- checklist desktop
```

The script builds a virtual machine with a temporary SSH key.
It enables passwordless sudo inside that virtual machine.
It copies the repository to `~/provision`.
It runs automated prechecks over SSH.
It then prompts a manual checklist.

The virtual machine is deleted after the run.
1Password sign-in stays manual.
Sign in inside the virtual machine before the authentication checks.
Desktop checks need you to view the QEMU window.

## Direct Nix commands

From the repository root:

```bash
nix flake check ./system
nix build ./system#checks.x86_64-linux.server-virtual-machine
nix build ./system#checks.x86_64-linux.desktop-virtual-machine
nixos-rebuild build-vm --flake ./system#desktop
```

`nix flake check ./system` evaluates both profiles.
It runs the server virtual machine test and other flake checks.
Keep desktop virtual machine builds selective and manual.

The installer app is exposed as `./system#install`.
It is intended for a NixOS live environment and prompts for a disk and password.

## Desktop validation

Use the desktop end-to-end test for manual validation.

```bash
mise -C development run test-end-to-end -- checklist desktop
```

Or build the desktop virtual machine directly:

```bash
nixos-rebuild build-vm --flake ./system#desktop
./result/bin/run-*-vm
```

Set a temporary `hursh` password from the virtual machine console for testing.

Manual desktop checks:

- Hyprland session works.
- Wallpaper and Waybar appear.
- Fuzzel, Thunar, Mako, and Overskride open.
- Launcher includes Restart and Shut down.
- Lock screen works.
- Screenshots and Kooha recording work.
- Wdisplays shows screens.
- Fonts render.
- Vivaldi policies are present under `/etc/vivaldi/policies/managed`.
- Ghostty launches.
- Neovim launches in Ghostty.
- OpenCode launches with the DeepSeek provider configured.
- 1Password GUI and CLI work after sign-in.
- SSH agent socket exists at `~/.1password/agent.sock`.
- Dotfiles and skills exist.

The virtual machine has no 1Password session until you sign in manually.
Desktop virtual machine checks stay selective and manual.

## Continuous integration

Runs on pull requests and pushes to `main`.
It installs Nix and Bun.
It checks formatting, lint, types, and unit tests.
It evaluates both profiles and runs the server virtual machine test.
Desktop and end-to-end checks remain manual.

See `AGENTS.md` for change rules.

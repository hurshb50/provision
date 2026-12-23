# Development

Provisioning lives in `nixos/`, `home/`, and `provisioning/`.
Development tooling lives in `development/`.
System configuration uses flakes and NixOS modules.
User configuration uses Home Manager.

## Prerequisites

Use a NixOS host with flakes enabled.
The repository configuration enables `nix-command` and flakes.
VM tests need hardware virtualization support.
There is no `install-dependencies` task.

## Tasks

Run development commands from `development/`:

```bash
mise -C development run format-check
mise -C development run lint-check
mise -C development run check
```

Fix formatting:

```bash
mise -C development run format-fix
```

Task summary:

- `format-check`: check Nix and shell formatting
- `format-fix`: apply formatting
- `lint-check`: run shell lint checks
- `check`: evaluate configurations and flake checks
- `test-vm`: run the server VM test
- `build-desktop-vm`: build the desktop VM

## Direct Nix commands

From the repository root:

```bash
nix flake check
nix build .#checks.x86_64-linux.server-vm
nixos-rebuild build-vm --flake .#desktop
```

`nix flake check` evaluates both profiles.
It runs the server VM test and other flake checks.
Keep desktop VM builds selective and manual.

## Server VM test

The server VM test lives in `nix/tests/server-vm.nix`.
It checks:

- the system boots
- hostname is `server`
- user `hursh` exists
- Docker is active
- `hursh` is in the `docker` group
- `git` and `op` are available
- the auth script is executable
- Home Manager dotfiles exist
- desktop packages are absent

Run it with:

```bash
mise -C development run test-vm
```

## Desktop validation

Build the desktop VM:

```bash
mise -C development run build-desktop-vm
```

Or run directly:

```bash
nixos-rebuild build-vm --flake .#desktop
./result/bin/run-*-vm
```

Set a temporary `hursh` password from the VM console for testing.

Manual desktop checks:

- GNOME session works.
- Wallpaper and theme appear.
- Fonts render.
- Brave policies are present under `/etc/brave/policies/managed`.
- Zed launches.
- 1Password GUI and CLI work after sign-in.
- SSH agent socket exists at `~/.1password/agent.sock`.
- Dotfiles and skills exist.

The VM has no 1Password session until you sign in manually.
Desktop VM checks stay selective and manual.

## Continuous integration

Runs on pull requests and pushes to `main`.
It installs Nix with flake support.
It evaluates both profiles and runs checks.
Desktop VM builds remain manual.

See `AGENTS.md` for change rules.

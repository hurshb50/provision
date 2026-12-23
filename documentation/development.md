# Development

Provisioning lives in `nixos/`, `home/`, and `provisioning/`.
Development tooling lives in `development/`.
System configuration uses flakes and NixOS modules.
User configuration uses Home Manager.

## Prerequisites

Use a NixOS host with flakes enabled.
On non-NixOS hosts, `install-dependencies` installs nix-portable.
nix-portable supports `x86_64-linux` only.
End-to-end tests work with Nix or nix-portable.
Desktop end-to-end tests need a graphical session.
VM tests need hardware virtualization support.
Development tasks use Bun through `mise`.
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

- `install-dependencies`: install Bun dependencies
- `format-check`: check TypeScript formatting
- `format-fix`: apply TypeScript formatting
- `lint-check`: check TypeScript lint
- `lint-fix`: fix TypeScript lint issues
- `type-check`: check TypeScript types
- `test-unit`: run unit tests
- `test-integration`: run flake evaluation and VM tests
- `test-end-to-end`: run a manual end-to-end VM check

## Test levels

Unit tests run in Bun with no Nix evaluation.
Integration tests evaluate the flake and build NixOS VM tests.
End-to-end tests boot a disposable VM for manual checks.

## Unit tests

Unit tests live in `development/source/tests/unit`.
They cover:

- shared Bun helpers
- the authentication script
- Brave preferences
- repository layout and migration rules
- end-to-end helper functions

Run them with:

```bash
mise -C development run test-unit
```

## Integration tests

Integration tests live in `development/source/scripts/test-integration.ts`.
They run `nix flake check --no-build` and selected VM tests.

```bash
mise -C development run test-integration -- server
mise -C development run test-integration -- desktop
mise -C development run test-integration -- all
```

The server VM test lives in `nix/tests/server-vm.nix`.
The desktop VM test lives in `nix/tests/desktop-vm.nix`.
Both boot NixOS and check system state.

The server VM test checks:

- the system boots
- hostname is `server`
- user `hursh` exists
- Docker is active
- `hursh` is in the `docker` group
- `git`, `op`, and `gh` are available
- the auth script runs with Bun
- Home Manager dotfiles exist
- desktop packages are absent

The desktop VM test checks:

- the system boots
- hostname is `desktop`
- GNOME, Brave, Zed, and 1Password are installed
- Brave policies and preferences exist
- fonts resolve
- Home Manager dotfiles exist
- desktop shells export `SSH_AUTH_SOCK`
- dconf settings and GNOME extensions exist

Keep desktop VM builds selective and manual in CI.

## End-to-end test

End-to-end tests live in `development/source/scripts/test-end-to-end.ts`.
They boot a disposable VM from the current working tree.
Requirements:

- a clean git working tree
- Nix with flakes
- virtualization support
- a graphical session for desktop VMs

Run one profile:

```bash
mise -C development run test-end-to-end -- server
mise -C development run test-end-to-end -- desktop
```

The script builds a VM with a temporary SSH key.
It enables passwordless sudo inside that VM.
It copies the repository to `~/provision`.
It runs automated prechecks over SSH.
It then prompts a manual checklist.

The VM is deleted after the run.
1Password sign-in stays manual.
Sign in inside the VM before the authentication checks.
Desktop checks need you to view the QEMU window.

## Direct Nix commands

From the repository root:

```bash
nix flake check
nix build .#checks.x86_64-linux.server-vm
nix build .#checks.x86_64-linux.desktop-vm
nixos-rebuild build-vm --flake .#desktop
```

`nix flake check` evaluates both profiles.
It runs the server VM test and other flake checks.
Keep desktop VM builds selective and manual.

## Desktop validation

Use the desktop end-to-end test for manual validation.

```bash
mise -C development run test-end-to-end -- desktop
```

Or build the desktop VM directly:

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
It installs Nix and Bun.
It checks formatting, lint, types, and unit tests.
It evaluates both profiles and runs the server VM test.
Desktop and end-to-end checks remain manual.

See `AGENTS.md` for change rules.

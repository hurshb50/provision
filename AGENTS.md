# AGENTS.md

## Scope

NixOS provisioning repository; no application code.

Flake checks live in `nix/checks.nix`.

NixOS VM tests live in `nix/tests`.

## Layout

```text
flake.nix                        Flake outputs and configurations
flake.lock                       Pinned flake inputs
hosts/                           Per-machine hardware configuration
  desktop/                       Desktop host files
  server/                        Server host files
nix/                             Flake helpers, packages, checks, tests
  lib/mk-system.nix              System builder
  packages/                      Local Nix packages
  checks.nix                     Flake checks
  tests/                         NixOS VM tests
nixos/                           NixOS system modules
  common.nix                     Shared system module
  desktop.nix                    Desktop profile module
  server.nix                     Server profile module
  modules/                       Shared system modules
  desktop/                       Desktop system modules
home/                            Home Manager modules
  common.nix                     Shared user module
  desktop.nix                    Desktop user module
  modules/                       Shared user modules
  desktop/                       Desktop user modules
provisioning/dotfiles/common/    Shared dotfiles
provisioning/dotfiles/desktop/   Desktop dotfiles
provisioning/policies/common/    Shared policies
provisioning/policies/desktop/   Desktop policies
provisioning/source/scripts/     Provisioning scripts
development/                     Development tooling
  mise/config.toml               Development tasks
  source/                        Bun scripts and tests
documentation/                   Guides
```

## Rules

- Target NixOS only.
- Target `x86_64-linux` only.
- Use one profile per machine: `desktop` or `server`.
- Never combine profiles.
- Use username `hursh`.
- Use hostnames `desktop` and `server`.
- Use flakes and NixOS modules.
- Use Home Manager as a NixOS module.
- Shared dotfiles: `provisioning/dotfiles/common`.
- Desktop dotfiles: `provisioning/dotfiles/desktop`.
- Policies: `provisioning/policies/common` and `provisioning/policies/desktop`.
- Provisioning scripts: `provisioning/source/scripts`.
- Use Bun for provisioning scripts.
- Shared system modules: `nixos/modules`.
- Desktop system modules: `nixos/desktop`.
- Shared user modules: `home/modules`.
- Desktop user modules: `home/desktop`.
- Hardware files: `hosts/<profile>/hardware-configuration.nix`.
- Replace hardware templates with `nixos-generate-config` output.
- Never commit secrets.
- Never commit passwords.
- Set passwords manually.
- Do not add apt or `mise bootstrap` provisioning.
- Sign in to 1Password manually.
- Auth script: `provisioning/source/scripts/setup-authentication.ts`.
- Default GitHub reference: `op://Personal/GitHub/token`.
- Desktop SSH key: `provision-personal`.
- Development tasks: `development/mise/config.toml`.
- Use Bun for development tooling and tests.
- Keep provisioning code independent from development code.
- Target configurations must not reference `development/` or `provisioning/source/`.
- Run development commands with `mise -C development`.
- Permit unfree packages for 1Password only.
- Keep weekly Nix GC with 30-day retention.

## Validation

```bash
mise -C development run format-check
mise -C development run lint-check
mise -C development run type-check
mise -C development run test-unit
mise -C development run test-integration -- server
mise -C development run test-end-to-end -- server
nix flake check
nixos-rebuild build-vm --flake .#desktop
```

Keep desktop VM checks selective and manual.
Keep end-to-end checks manual.

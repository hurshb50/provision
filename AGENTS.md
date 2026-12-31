# AGENTS.md

## Scope

NixOS machine configuration repository; no application code.

Flake checks live in `system/source/assets/tests/checks.nix`.

NixOS virtual machine tests live in `system/source/assets/tests`.

## Layout

```text
system/                              Machine configuration
  flake.nix                          Flake outputs and configurations
  flake.lock                         Pinned flake inputs
  source/assets/dotfiles/common/     Shared dotfiles
  source/assets/dotfiles/desktop/    Desktop dotfiles
  source/assets/dotfiles/server/     Server dotfiles
  source/assets/hosts/               Host configurations and hardware
  source/assets/packages/            Local Nix packages
  source/assets/policies/common/     Shared policies
  source/assets/policies/desktop/    Desktop policies
  source/assets/policies/server/     Server policies
  source/assets/modules/             Shared Nix and Bun modules
  source/assets/scripts/             Setup scripts
  source/assets/tests/               Checks and virtual machine tests
development/                         Development tooling
  mise.toml                          Development tasks
  source/                            Bun scripts and tests
documentation/                       Guides
```

## Rules

- Target NixOS only.
- Target `x86_64-linux` only.
- Use one profile per machine: `desktop` or `server`.
- Never combine profiles.
- Use username `hursh`.
- Use hostnames `desktop` and `server`.
- Repository path: `~/workspaces/provision`.
- Use flakes and NixOS modules.
- Use Home Manager as a NixOS module.
- Desktop profile uses Hyprland on Wayland.
- Keep desktop tools light and GUI-based.
- Use generic launcher names.
- Shared dotfiles: `system/source/assets/dotfiles/common`.
- Desktop dotfiles: `system/source/assets/dotfiles/desktop`.
- Server dotfiles: `system/source/assets/dotfiles/server`.
- Policies: `system/source/assets/policies/common`, `system/source/assets/policies/desktop`, and `system/source/assets/policies/server`.
- Setup scripts: `system/source/assets/scripts`.
- Use Bun for setup scripts.
- Shared modules: `system/source/assets/modules`.
- Host configurations: `system/source/assets/hosts`.
- Hardware files: `system/source/assets/hosts/<profile>-hardware.nix`.
- Replace hardware templates with `nixos-generate-config` output.
- Never commit secrets.
- Never commit passwords.
- Set passwords manually.
- Do not add apt or `mise bootstrap` setup.
- Sign in to 1Password manually.
- Auth script: `system/source/assets/scripts/setup-authentication.ts`.
- Default GitHub reference: `op://Personal/GitHub/token`.
- Desktop SSH key: `provision-personal`.
- Development tasks: `development/mise.toml`.
- Use Bun for development tooling and tests.
- Keep machine code independent from development code.
- Target configurations must not reference `development/`.
- Flake files: `system/flake.nix` and `system/flake.lock`.
- Local packages: `system/source/assets/packages`.
- Track deferred design work in `documentation/ideas.md`.
- Run development commands with `mise -C development`.
- Permit unfree packages for 1Password and Vivaldi only.
- Keep weekly Nix garbage collection with 30-day retention.

## Validation

```bash
mise -C development run format-check
mise -C development run lint-check
mise -C development run type-check
mise -C development run test-unit
mise -C development run test-integration -- server
mise -C development run test-integration -- desktop
mise -C development run test-end-to-end -- server
nix flake check ./system
nixos-rebuild build-vm --flake ./system#desktop
```

Keep desktop virtual machine checks selective.
Keep end-to-end checks manual.

# AGENTS.md

## Scope

NixOS machine configuration repository; no application code.

Flake checks live in `system/source/tests/checks.nix`.

NixOS virtual machine tests live in `system/source/tests`.

## Layout

```text
system/                              Machine configuration
  flake.nix                          Flake outputs and configurations
  flake.lock                         Pinned flake inputs
  source/dotfiles/common/            Shared dotfiles
  source/dotfiles/desktop/           Desktop dotfiles
  source/dotfiles/server/            Server dotfiles
  source/hosts/                      Host configurations and hardware
  source/packages/                   Local Nix packages
  source/policies/common/            Shared policies
  source/policies/desktop/           Desktop policies
  source/policies/server/            Server policies
  source/modules/                    Shared Nix and Bun modules
  source/scripts/                    Setup scripts
  source/tests/                      Checks and virtual machine tests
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
- Repository path: `~/provision`.
- Use flakes and NixOS modules.
- Use Home Manager as a NixOS module.
- Desktop profile uses Hyprland on Wayland.
- Keep desktop tools light and GUI-based.
- Use generic launcher names.
- Shared dotfiles: `system/source/dotfiles/common`.
- Desktop dotfiles: `system/source/dotfiles/desktop`.
- Server dotfiles: `system/source/dotfiles/server`.
- Policies: `system/source/policies/common`, `system/source/policies/desktop`, and `system/source/policies/server`.
- Setup scripts: `system/source/scripts`.
- Use Bun for setup scripts.
- Shared modules: `system/source/modules`.
- Host configurations: `system/source/hosts`.
- Hardware files: `system/source/hosts/<profile>-hardware.nix`.
- Replace hardware templates with `nixos-generate-config` output.
- Never commit secrets.
- Never commit passwords.
- Set passwords manually.
- Do not add apt or `mise bootstrap` setup.
- Sign in to 1Password manually.
- Auth script: `system/source/scripts/setup-authentication.ts`.
- Default GitHub reference: `op://Personal/GitHub/token`.
- Default DeepSeek reference: `op://Personal/Deepseek/credential`.
- Desktop SSH key: `provision-personal`.
- Development tasks: `development/mise.toml`.
- Use Bun for development tooling and tests.
- Keep machine code independent from development code.
- Target configurations must not reference `development/`.
- Flake files: `system/flake.nix` and `system/flake.lock`.
- Local packages: `system/source/packages`.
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
mise -C development run test-end-to-end -- checklist server
nix flake check ./system
nixos-rebuild build-vm --flake ./system#desktop
```

Keep desktop virtual machine checks selective.
Keep end-to-end checks manual.

# AGENTS.md

## Scope

Provisioning repository; no application code.

Unit tests live in `development/source/tests/unit`.

Integration tests live in `development/source/tests/integration`.

Current plan and status: `documentation/plan.md`.

## Layout

```text
bootstrap.sh                   Fresh machine bootstrap
mise/config.toml               Common configuration
mise/desktop.toml              Shared desktop configuration
mise/config.<profile>.toml     Profile configuration
provisioning/dotfiles/common/  Shared dotfiles
provisioning/dotfiles/desktop/ Desktop dotfiles
provisioning/policies/common/  Shared policies
provisioning/policies/desktop/ Desktop policies
provisioning/source/scripts/  Provisioning scripts
provisioning/source/modules/  Provisioning helpers
development/mise/config.toml  Development tasks
development/source/scripts/   Development scripts
development/source/modules/   Development helpers
development/source/tests/unit/ Unit tests
development/source/tests/integration/ Docker integration tests
development/Dockerfile         Local container
documentation/                 Guides
```

## Rules

- Use one profile per machine: `desktop`, `server`.
- Never combine profiles.
- Shared dotfiles: `provisioning/dotfiles/common`.
- Desktop dotfiles: `provisioning/dotfiles/desktop`.
- Policies: `provisioning/policies/common` and `provisioning/policies/desktop`.
- Provisioning scripts: `provisioning/source/scripts`.
- Provisioning helpers: `provisioning/source/modules`.
- Development tasks: `development/mise/config.toml`.
- Development scripts: `development/source/scripts`.
- Development helpers: `development/source/modules`.
- Unit tests: `development/source/tests/unit`.
- Integration tests: `development/source/tests/integration`.
- Shared desktop configuration: `mise/desktop.toml`.
- Profile configuration: `mise/config.<profile>.toml`.
- Repository paths: use `{{ config_root }}`.
- `mise` sources: use `../provisioning/dotfiles/...` or `../provisioning/policies/...`.
- Keep `dotfiles.root = ".."`.
- `desktop.toml` is included, not selected.
- Keep provisioning code independent from development code.
- Target mise configurations must not reference `source/` or `development/`.
- Run development commands from `development/` with `mise -C development`.
- Never commit secrets.
- Keep 1Password apt source cleanup.

## Validation

Run `mise -C development run install-dependencies` for local end-to-end prerequisites.

```bash
mise -C development run format-check
mise -C development run lint-check
mise -C development run type-check
mise -C development run test-unit
MISE_ENV=desktop mise config ls
MISE_ENV=server mise config ls
```

```bash
docker build -f development/Dockerfile -t provision .
```

Heavy checks run on demand:

```bash
mise -C development run test-integration -- container
mise -C development run test-integration -- virtual-machine <profile>
mise -C development run test-end-to-end -- <profile>
```

Keep desktop virtual machine checks selective and manual.

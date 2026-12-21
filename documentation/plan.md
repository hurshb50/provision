# Plan

Definitive implementation plan for `provision`.

This file is the starting point for fresh agent sessions.

Update only the current stage marker when progress changes.

Do not turn this file into a change log.

## Purpose

`provision` provisions Ubuntu desktops and servers.

It manages:

- Apt packages and repositories
- mise tools
- Dotfiles
- Brave and 1Password policies
- Authentication helpers
- Desktop configuration

Target operating system: Ubuntu 26.04.

There is no application code.

## Current State

Stages 1 through 8 are complete and merged.

Stage 9 has no pending features.

Repository layout today:

```text
bootstrap.sh
mise/
  config.toml
  desktop.toml
  config.<profile>.toml

provisioning/
  dotfiles/
    common/
    desktop/
  policies/
    common/
    desktop/
  source/
    scripts/
    modules/

development/
  mise/
    config.toml
  source/
    scripts/
    modules/
    tests/
      integration/
      unit/
  Dockerfile
  package.json
  bunfig.toml
  tsconfig.json
  bun.lock
  .gitignore

documentation/
  usage.md
  development.md
  ideas.md
  plan.md

.github/
  workflows/continuous-integration.yml
  pull_request_template.md
```

## Requirements And Decisions

These decisions reflect prior discussion.

Change them only with a deliberate plan update.

### Provisioning

- Provide `bootstrap.sh` for fresh machines.
- Keep mise bootstrap and mise dotfiles.
- Do not add Ansible, Nix, or Chezmoi.
- Keep one profile per machine:
  - `desktop`
  - `server`
- Never combine profiles.
- Do not support work profiles.
- Persist the active profile with mise `--save-env`.
- Desktop SSH keys live in 1Password; GitHub uses `gh`.
- Keep 1Password apt source cleanup. It is intentional.
- Never commit secrets.

### Repository Separation

- Keep one repository.
- Provisioning lives under `mise/` and `provisioning/`.
- `mise/` is the root provisioning entrypoint.
- `provisioning/dotfiles`: deployed dotfiles.
- `provisioning/policies`: deployed policies.
- `provisioning/source/scripts`: provisioning scripts.
- `provisioning/source/modules`: provisioning helpers.
- Development lives under `development/`.
- `development/mise/config.toml`: development tasks.
- `development/source/scripts`: development scripts.
- `development/source/modules`: development helpers.
- `development/source/tests`: unit and integration tests.
- `development/Dockerfile`: local container.
- `development/.gitignore`: development ignores.
- Target mise configurations must not reference `source/` or `development/`.
- Provisioning code must not import from `development/`.
- Development code may import provisioning modules.
- Never mix provisioning and development files.
- Run development commands from `development/` with `mise -C development`.
- Keep development dependencies out of target machines.
- Bootstrap must not install development dependencies.

### Language And Tooling

- Keep TypeScript and Bun in this repository.
- The user has a future separate combined repository for TypeScript + Bun, Python + uv, and Rust + Cargo.
- Do not bring Python or Rust into this repository without a new decision.
- Keep the strict lint configuration in `development/bunfig.toml`.
  - It exists for deterministic agent output.
  - Do not trim it just to reduce line count.
- Bun currently uses canary because `bun lint` is unavailable in stable 1.4.5.
- Do not install Bun development dependencies during bootstrap.
- Development dependencies live in `development/package.json`.
- Run `bun install` in `development/`.
- `bun install` is for development and continuous integration only.

### Repository User Experience

- Keep the repository simple and obvious without an agent.
- Use `modules`, not `lib`.
- Put provisioning scripts under `provisioning/source/scripts`.
- Put development scripts and tests under `development/source/`.
- Group dotfiles and policies under `provisioning/`.
- Use one clear home for each file.
- Keep documentation short and minimal.
- Track future ideas in `documentation/ideas.md`.
- Avoid abbreviations in repository-owned names, documentation, and user-facing text where practical.
- Use full words in file names, task names, identifiers, and prose.
- Keep external command names, product names, standard formats and protocols, standard environment variables, and tool configuration filenames unchanged.
- Apply the same rule to existing names during Stage 5.

### Scripts

- Provisioning scripts live in `provisioning/source/scripts`.
- Development scripts live in `development/source/scripts`.
- Scripts are split into user-facing tasks and internal hooks.
- Tasks should feel like small command-line interfaces:
  - Clear purpose
  - `--help` and usage
  - Simple flags
  - Clean errors
  - Predictable exit codes
  - Small styled terminal output
- Hooks stay internal and quiet.
- Keep scripts thin over modules.
- Tests import the same modules.
- Avoid runtime npm dependencies. Provisioning scripts run during bootstrap.
- Presentation belongs in a small shared module, not mixed into logic.
- Avoid heavy terminal interface frameworks.

### Dotfile Grouping

Group by deployment scope, not by tool.

Layers under `provisioning/dotfiles/`:

- `common/`: all profiles
- `desktop/`: desktop profile

Rules:

- Create a folder only when multiple profiles genuinely share files.
- Create a tool group only for an independently swappable tool.
- Do not create `server/` until shared server files exist.
- Profile dotfile groups are compositions.

Expected compositions:

- `desktop`: `desktop`
- `server`: no optional groups

Common dotfiles remain always active through `[dotfiles]`.

Current shared candidates under `provisioning/dotfiles/`:

- `desktop`: fonts, wallpapers, Zed files, SSH configuration

### Testing

Use clear names:

- Unit tests: configuration checks and pure logic
- Integration tests: automated provisioning in containers and virtual machines
- End-to-end tests: manual full-profile walkthroughs

Do not call them smoke tests.

Testing expectations:

- Unit tests and development scripts live under `development/source/`.
- Provisioning scripts live under `provisioning/source/scripts`.
- Tests never run during bootstrap.
- Fast tests run on every pull request.
- Integration tests run locally in Docker or Multipass.
- End-to-end tests run manually on disposable virtual machines.
- Hosted GitHub Actions usually lack reliable hardware virtualization, so avoid virtual machine matrices there.
- Containers cannot test systemd, D-Bus, GNOME, interactive 1Password, or reboot.
- Desktop virtual machine checks are selective.
- Use stub commands and temporary homes. Never use real secrets in tests.
- Integration virtual machine checks use the local working tree.
- End-to-end checks require a clean pushed branch matching origin.
- End-to-end checks cover graphical desktop behavior, application launch, authentication flows, and reboot where applicable.
- Always clean up containers, images, virtual machines, and overlays.

### Delivery Workflow

- Work through pull requests.
- Keep pull request descriptions structured:
  - What changed
  - Why
  - Validation
- Validation covers test changes and checks beyond continuous integration.
- Do not repeat continuous integration status in the pull request description.
- Squash merge only.
- Squash title = pull request title.
- Squash message = pull request body.
- Remote branches auto-delete after merge.
- Clean up the local branch after merge and return to `main`.
- No direct commits to `main`.

## Current Scripts

### Provisioning Tasks

- `provisioning/source/scripts/setup-authentication.ts`
  - User command-line interface.
  - Reads GitHub token from 1Password.
  - Signs in with `gh`.
  - Creates the shared Ed25519 SSH key on desktop.
  - Uses server-specific guidance for the `server` profile.
- `provisioning/source/scripts/doctor.ts`
  - User command-line interface per profile.
  - Checks commands, tools, packages, symlinks, files, fonts, Docker, and desktop-only checks.

### Development Tasks

- `development/source/scripts/test-integration.ts`
  - Command-line interface with `container` and `virtual-machine` subcommands.
  - Runs fresh bootstrap, doctor, and idempotent rerun.
- `development/source/scripts/test-end-to-end.ts`
  - Manual full-profile workflow.
  - Desktop profiles use libvirt overlays; server profiles use Multipass.
  - Prints manual bootstrap and setup instructions, then an interactive checklist.

### Provisioning Scripts

- `provisioning/source/scripts/gnome-settings.ts`
  - Desktop hook.
  - Skips without a D-Bus session.
  - Caches schema lookups.
- `provisioning/source/scripts/zed-desktop-entry.ts`
  - Desktop hook.
  - Writes the Zed desktop entry.

### Removed In Stage 1

- `teardown.ts`
- `post-bootstrap.ts`
- `one-password-debsig.ts`
- 1Password debsig policy assets

Do not reintroduce these without a new decision.

### Provisioning Modules

- `provisioning/source/modules/arguments.ts`: reads command-line arguments and detects help flags
- `provisioning/source/modules/command.ts`: supports captured and interactive commands; drains streams; catches failures
- `provisioning/source/modules/files.ts`
- `provisioning/source/modules/log.ts`
- `provisioning/source/modules/mise.ts`: checks mise bootstrap and dotfile state
- `provisioning/source/modules/one-password.ts`: rejects empty secrets
- `provisioning/source/modules/session.ts`: detects D-Bus sessions
- `provisioning/source/modules/terminal.ts`: shared terminal output

### Development Modules

- `development/source/modules/end-to-end.ts`: end-to-end checklist and desktop domain helpers

## Stage 1: Stabilize — Done

Delivered:

- Pull request continuous integration with profile validation
- Expanded unit tests
- Fixed command runner
- Interactive Jira setup
- Server authentication cleanup
- Removed obsolete scripts and debsig assets
- Docker context and Git initialization fixes
- Documentation prerequisites and updates
- Structured pull request template

## Stage 2: Improve Repository Shape — Done

Historical layout; see Current State and Stage 6 for the active structure.

Goal: change structure without changing behavior.

Target shape:

```text
mise/
  config.toml
  desktop.toml
  config.<profile>.toml

assets/
  dotfiles/
    common/
    desktop/
    work/
    personal/
    work-desktop/
    personal-desktop/
  policies/
    common/
    work-desktop/
    personal-desktop/

source/
  scripts/
    tasks/
    hooks/
  modules/
  tests/
    unit/
```

Tasks:

- Move `.mise/` to `mise/`.
- Group dotfiles and policies under `assets/`.
- Move shared desktop assets into `assets/dotfiles/desktop/`.
- Move shared work assets into `assets/dotfiles/work/`.
- Move shared personal assets into `assets/dotfiles/personal/`.
- Keep profile folders for differences only.
- Remove duplicate fonts and wallpapers.
- Keep policies split by shared versus desktop profile.
- Split user scripts into `source/scripts/tasks/`.
- Split hook scripts into `source/scripts/hooks/`.
- Move `source/unit/` to `source/tests/unit/`.
- Update tests, imports, configuration paths, group roots, tasks, README, and AGENTS.
- Keep behavior unchanged.

Do not create `server/` yet.

Validation:

- Format check
- Lint check
- Type check
- Unit tests
- All four profile configuration, task, and plan checks
- Desktop Docker build
- Server Docker build
- Desktop and server container doctor checks

## Stage 3: Polish Scripts — Done

- Add `provisioning/source/modules/terminal.ts`.
- Keep presentation minimal and dependency-free.
- Add help and usage to user tasks.
- Add descriptions to mise tasks.
- Keep hooks quiet and internal.
- Keep scripts as thin entry points.
- Shrink `doctor` around checks mise cannot provide.
- Use mise bootstrap and dot status for declared state.
- Cache GNOME schema lookups.
- Keep tests focused on module logic.

## Stage 4: Build Test Confidence — Done

- Expand unit tests for modules and scripts.
- Add Docker integration test for the server profile.
- Cover bootstrap, doctor, and idempotent rerun.
- Add local Multipass server end-to-end script.
- Keep desktop virtual machine checks selective.
- Keep heavier checks manual or on demand.

## Stage 5: Refine Testing And Naming — Done

Goal: make tests match their real scope and remove repository-owned abbreviations.

Paths in this stage refer to the pre-Stage-6 layout.

Manual virtual machine profiles remain on-demand checks.

### Abbreviation Cleanup

- Rename `source/modules/args.ts` to `arguments.ts`.
- Rename `source/tests/unit/args.test.ts` to `arguments.test.ts`.
- Rename `readArgs` to `readCommandArguments`.
- Rename `source/modules/op.ts` to `one-password.ts`.
- Rename `source/scripts/tasks/setup-auth.ts` to `setup-authentication.ts`.
- Rename the `setup-auth` task to `setup-authentication`.
- Rename `GITHUB_TOKEN_REF` to `GITHUB_TOKEN_REFERENCE`.
- Rename `JIRA_TOKEN_REF` to `JIRA_TOKEN_REFERENCE`.
- Rename repository-owned identifiers to full words:
  - `args`, `env`, `repoRoot`, `ref`, `proc`
  - `REPO_ROOT`, `TEMP_DIR`, `TEMP_PREFIX`
- Expand documentation terms:
  - continuous integration
  - pull request
  - virtual machine
  - command-line interface
  - operating system
  - repository
  - configuration
  - authentication
  - reference
  - documentation
  - graphical user interface
  - terminal interface
- Keep external command names, product names, standard formats and protocols, standard environment variables, and tool configuration filenames unchanged.
- Update tests, configuration, and documentation.

### Integration Command-Line Interface

- Turn `test-integration` into a command-line interface with subcommands.
- `container`:
  - Runs the current Docker check for `server`.
  - Uses the local working tree.
- `virtual-machine`:
  - Runs fresh Multipass checks.
  - Supports all profiles.
  - Uses the local working tree.
  - Copies the working tree into the virtual machine.
  - Does not require a pushed branch.
  - Has no revision argument.
  - Runs bootstrap, doctor, and idempotent rerun.
  - Runs desktop profiles headless.
  - Cleans up virtual machines and local artifacts.
- Keep profile as an argument.

### Manual End-To-End

- Replace the current server-only script with a manual full-profile workflow.
- Command: `mise -C source run test-end-to-end -- <profile>`.
- Verify the working tree is clean.
- Verify the current branch exists on `origin`.
- Verify the local commit matches `origin`.
- Fail with clear instructions when out of sync.
- Use the pushed branch as the source.
- Desktop profiles:
  - Use libvirt with a clean base virtual machine.
  - Create a disposable overlay for each run.
  - Run graphical user interface and authentication checks.
- Server profiles:
  - Use Multipass.
  - Run authentication and terminal checks.
- Run bootstrap and doctor automatically.
- Present a profile-specific checklist.
- Cover GNOME settings, fonts, wallpaper, Zed, Brave, shell, 1Password, GitHub, Jira, Secure Shell, and reboot.
- Never snapshot after sign-in.
- Delete overlays and virtual machines after every run.
- Document base desktop virtual machine setup.

### Validation

- Format check
- Lint check
- Type check
- Unit tests
- All four profile configuration checks
- `mise -C source run test-integration -- container`
- `mise -C source run test-integration -- virtual-machine` for each profile
- Selected manual end-to-end profiles
- Verify no leftover virtual machines, containers, images, or overlays

## Stage 6: Separate Provisioning And Development — Done

Goal: separate target provisioning from developer tooling.

Manual virtual machine profiles remain on-demand checks.

### Tasks

- Move dotfiles and policies to `provisioning/`.
- Move provisioning scripts to `provisioning/source/scripts/`.
- Flatten tasks and hooks into `provisioning/source/scripts/`.
- Move provisioning modules to `provisioning/source/modules/`.
- Move development scripts to `source/scripts/`.
- Move development modules to `source/modules/`.
- Move tests to `source/tests/`.
- Move Bun configuration, package files, lockfile, and Dockerfile to `source/`.
- Add `source/mise/config.toml` development tasks.
- Remove development tasks from root `mise/config.toml`.
- Update profile script paths and configuration sources.
- Update tests, imports, continuous integration, documentation, and AGENTS.
- Add boundary tests for target and development separation.
- Keep behavior unchanged.

Target shape:

```text
mise/
  config.toml
  desktop.toml
  config.<profile>.toml

provisioning/
  dotfiles/
  policies/
  scripts/
  modules/

source/
  mise/config.toml
  package.json
  bunfig.toml
  tsconfig.json
  bun.lock
  Dockerfile
  scripts/
  modules/
  tests/
    unit/
    integration/

documentation/
  usage.md
  development.md
  ideas.md
  plan.md
```

Rules:

- Target mise configurations never reference `source/`.
- Provisioning code never imports from `source/`.
- Development code may import provisioning modules.
- Root `mise/config.toml` contains no development tasks.
- Development commands run from `source/` with `mise -C source`.
- Bootstrap never installs development dependencies.

Validation:

- Format check
- Lint check
- Type check
- Unit tests
- Boundary tests
- All four profile configuration checks
- `mise -C source run test-integration -- container`
- `docker build -f source/Dockerfile -t provision .`
- Selected manual end-to-end profiles
- Verify no leftover virtual machines, containers, images, or overlays

## Stage 7: Development Source Layout — Done

Goal: nest development code under `development/source/` while keeping one repository.

### Tasks

- Rename `source/` to `development/`.
- Move dev scripts, modules, and tests into `development/source/`.
- Move provisioning scripts and modules into `provisioning/source/`.
- Move `.gitignore` to `development/`.
- Remove `.gitattributes`.
- Update development mise tasks for the new working directory.
- Update relative imports, repository paths, tests, continuous integration, and documentation.
- Keep provisioning independent from development.
- Keep behavior unchanged.

Target shape:

```text
mise/
  config.toml
  desktop.toml
  config.<profile>.toml

provisioning/
  dotfiles/
  policies/
  source/
    scripts/
    modules/

development/
  mise/config.toml
  package.json
  bunfig.toml
  tsconfig.json
  bun.lock
  .gitignore
  Dockerfile
  source/
    scripts/
    modules/
    tests/
      unit/
      integration/

documentation/
  usage.md
  development.md
  ideas.md
  plan.md
```

Rules:

- Target mise configurations never reference `source/` or `development/`.
- Provisioning code never imports from `development/`.
- Development code may import provisioning modules.
- Root `mise/config.toml` contains no development tasks.
- Development commands run from `development/` with `mise -C development`.
- Bootstrap never installs development dependencies.

Validation:

- Format check
- Lint check
- Type check
- Unit tests
- Boundary tests
- All four profile configuration checks
- `mise -C development run test-integration -- container`
- `docker build -f development/Dockerfile -t provision .`

## Stage 8: Developer Setup — Done

Goal: automate local development host setup.

Delivered:

- `development/source/scripts/install-dependencies.ts`.
- `mise -C development run install-dependencies` task.
- Run `mise install` and `bun install`.
- Install host packages, create the test SSH key, and configure libvirt.
- Download Ubuntu 26.04 Desktop and create the base virtual machine with autoinstall.
- Rebuild the base virtual machine only with `--force`.
- Update documentation and tests.

Validation:

- Format check
- Lint check
- Type check
- Unit tests
- All four profile configuration checks

## Stage 9: Future Features — Pending

Track details in `documentation/ideas.md` until work starts:

- No pending features.

## Fresh Agent Checklist

1. Read `AGENTS.md`.
2. Read this plan and `documentation/ideas.md`.
3. Check the current stage marker.
4. Stay within the current stage.
5. Run development commands from `development/` with `mise -C development`.
6. Keep provisioning and development separated.
7. Use a branch and pull request.
8. Keep the pull request description structured.
9. Run required validation.
10. Clean up merged branches locally.

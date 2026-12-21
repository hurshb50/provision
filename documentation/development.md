# Development

Provisioning lives in `mise/` and `provisioning/`.

Development tooling lives in `development/`.

## Checks

Run development commands from `development/`:

```bash
cd development
bun install
mise run format-check
mise run lint-check
mise run type-check
mise run test-unit
```

After changing `package.json`, run `bun install` in `development/`.

Fix issues:

```bash
cd development
mise run format-fix
mise run lint-fix
```

## Docker

Build and run a local container from the repository root:

```bash
docker build -f development/Dockerfile -t provision .
docker run --rm -it provision
```

Choose a profile:

```bash
docker build -f development/Dockerfile -t provision --build-arg PROFILE=server .
```

The container has no systemd, D-Bus, or 1Password session.

## Integration

Run integration checks from `development/`:

```bash
cd development
mise run test-integration -- container
mise run test-integration -- virtual-machine <profile>
```

`container` checks `server` in Docker.
`virtual-machine` checks one profile in Multipass.
Both use the local working tree.

Covers fresh bootstrap, doctor, and idempotent bootstrap rerun.
Run these on demand because they build a container image or virtual machine.

## End-to-end

Run a manual end-to-end check from `development/`:

```bash
cd development
mise run test-end-to-end -- <profile>
```

The working tree must be clean, and the current branch must match `origin`.
Desktop profiles use libvirt and `virt-viewer`; server profiles use Multipass.
The script prints manual setup instructions starting with the bootstrap command.
It then presents a profile-specific checklist covering doctor, bootstrap rerun, reboot, and visual checks.
It deletes the overlay and virtual machine afterward.
Answer `y` for pass, `n` for fail, or `s` to skip.

### Local setup

Run from `development/`:

```bash
mise run install-dependencies
```

The task runs `mise install` and `bun install`, installs host packages, creates the test SSH key, configures libvirt, and creates the desktop base virtual machine.
It downloads the Ubuntu 26.04 Desktop image and can take a while.
Log out and back in after the first run so the libvirt group applies.

Rebuild the desktop base virtual machine with:

```bash
mise run install-dependencies -- --force
```

The desktop base virtual machine uses user `tester`, passwordless sudo, OpenSSH, automatic login, and the local test SSH key.
The baseline image is stored at `/var/lib/libvirt/images/provision/ubuntu-26.04-desktop.qcow2`.
The SSH key is stored at `~/.config/provision/virtual-machines/test-key`.
Never snapshot after signing in.
Each run creates a disposable overlay and deletes it afterward.

Desktop virtual machine checks stay selective and manual.
Containers and automated virtual machine checks cannot cover systemd, D-Bus, GNOME, interactive 1Password, or reboot behavior.

## Continuous integration

Runs on pull requests and pushes to `main`.

Checks format, lint, type check, unit tests, and profile configuration.

See `AGENTS.md` for change rules.

# Usage

Use exactly one profile per machine.

## Bootstrap

```bash
curl -fsSL https://raw.githubusercontent.com/hurshb50/provision/main/bootstrap.sh | bash -s -- desktop
```

Replace `desktop` with `server` for a server.

The script installs prerequisites and mise, then runs bootstrap.
It uses `--save-env` to store the profile in `~/.config/mise/miserc.local.toml`.
Later commands select it without `MISE_ENV` or `-E`.
An explicit `-E` still overrides it.

## After bootstrap

### Desktop

Sign in to the 1Password app.

Enable system authentication in Settings → Security.
In Settings → Developer, enable "Integrate with 1Password CLI" and the SSH agent.
Keep 1Password in the system tray.

Confirm CLI access:

```bash
op vault list
```

### Server

First-time sign-in:

```bash
eval $(op account add --signin)
op vault list
```

Later sign-ins:

```bash
eval $(op signin)
```

For non-interactive use, set `OP_SERVICE_ACCOUNT_TOKEN`.

Sessions expire after 30 minutes of inactivity.

Run the authentication tasks in the same shell.

Reboot after setup to apply desktop settings and Docker group membership.

## SSH

Desktop SSH keys live in 1Password.
The 1Password SSH agent signs requests.
The tracked `~/.ssh/config` routes `Host *` to the agent.

GitHub uses `gh`, not SSH.
The server profile uses local keys.

Run authentication once to create the shared key:

```bash
cd ~/.dotfiles
mise run setup-authentication
```

The key is Ed25519 and titled `provision-personal`.
All desktops use it from the `Personal` vault.
Set `SSH_KEY_VAULT` to override the vault.
Add the public key to target hosts.

## Tasks

Run tasks from the checkout:

```bash
cd ~/.dotfiles
mise run setup-authentication
```

On desktop, authentication also creates the shared SSH key.
Set `MISE_ENV=<profile>` to override the saved profile.
Show task help with `mise run <task> -- --help`.

## Checks

```bash
cd ~/.dotfiles
mise run doctor
```

Show every check:

```bash
cd ~/.dotfiles
mise run doctor -- --verbose
```

## Daily use

```bash
cd ~/.dotfiles
git pull
mise dot apply
```

## Update

Commit and push, then rerun bootstrap:

```bash
mise bootstrap \
  --from https://github.com/hurshb50/provision.git \
  --from-dir ~/.dotfiles \
  --update \
  --force-dotfiles \
  --yes
```

Switching profiles needs `-E <profile> --save-env --prune-dotfiles`.

## Troubleshooting

- Existing files: add `--force-dotfiles`.
- Profile conflicts: pass `-E <profile>`.
- Authentication tasks require 1Password.
- Desktop SSH requires the 1Password SSH agent.

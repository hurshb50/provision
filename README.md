# provision

NixOS machine configuration for desktop and server profiles.

The desktop profile uses Hyprland on Wayland.

## Install

1. Install NixOS from the ISO.
2. Clone to `~/provision`:

```bash
git clone https://github.com/hurshb50/provision.git ~/provision
cd ~/provision
```

3. Copy `nixos-generate-config` output to `system/source/hosts/desktop-hardware.nix` or `system/source/hosts/server-hardware.nix`.
4. Rebuild with the profile:

```bash
sudo nixos-rebuild switch --flake ./system#desktop
sudo nixos-rebuild switch --flake ./system#server
```

Use one profile per machine.
Set the `hursh` password after the first switch:

```bash
sudo passwd hursh
```

## Authentication

Sign in to 1Password manually first.
Then run the setup command:

```bash
setup-authentication desktop
setup-authentication server
```

The default GitHub reference is `op://Personal/GitHub/token`.
The default DeepSeek API key reference is `op://Personal/Deepseek/credential`.
Desktop creates or checks the `provision-personal` SSH key.
Desktop configures OpenCode with the DeepSeek key.
Server configures GitHub only.
Desktop SSH uses the 1Password SSH agent socket at `~/.1password/agent.sock`.

## Daily use

Pull changes and rebuild:

```bash
cd ~/provision
git pull
sudo nixos-rebuild switch --flake ./system#desktop
```

Use `./system#server` on servers.

List generations with `nixos-rebuild list-generations`.
Roll back with `sudo nixos-rebuild switch --rollback`.
Garbage collection runs weekly and keeps 30 days.
Log out and back in after Docker group changes.

## Documentation

- [Usage](documentation/usage.md)
- [Hyprland](documentation/hyprland.md)
- [Development](documentation/development.md)
- [Ideas](documentation/ideas.md)

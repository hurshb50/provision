# provision

NixOS machine configuration for desktop and server profiles.

The desktop profile uses Hyprland on Wayland.

## Install

Boot the NixOS minimal ISO with network access.

Enable flakes in a root shell:

```bash
sudo -i
export NIX_CONFIG='experimental-features = nix-command flakes'
```

Install the desktop profile:

```bash
flake='git+https://github.com/hurshb50/provision?dir=system'
nix run "$flake#install" -- desktop
```

Use `server` instead of `desktop` on servers.
The installer asks for a disk to erase and sets the `hursh` password.

Reboot:

```bash
sudo reboot
```

Sign in to 1Password manually, then run:

```bash
setup-authentication desktop
```

Use `setup-authentication server` on servers.

## Daily use

Pull changes and rebuild:

```bash
cd ~/provision
git pull
sudo nixos-rebuild switch --flake ./system#desktop
```

Use `./system#server` on servers.

Roll back with `sudo nixos-rebuild switch --rollback`.
Garbage collection runs weekly and keeps 30 days.

## Documentation

- [Usage](documentation/usage.md)
- [Hyprland](documentation/hyprland.md)
- [Development](documentation/development.md)
- [Ideas](documentation/ideas.md)

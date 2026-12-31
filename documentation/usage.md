# Usage

Use one profile per machine.
Profiles are `desktop` and `server`.
Target platform is `x86_64-linux` only.

## Install

The installer runs from the NixOS live environment and requires UEFI firmware and network access.

1. Boot the NixOS minimal ISO and connect to the network.
2. Open a root shell and enable flakes:

```bash
sudo -i
export NIX_CONFIG='experimental-features = nix-command flakes'
```

3. Install the profile:

```bash
nix run 'git+https://github.com/hurshb50/provision?dir=system#install' -- desktop

# For server:
nix run 'git+https://github.com/hurshb50/provision?dir=system#install' -- server
```

   The installer:
   - lists disks and confirms the selected disk path
   - creates a 1 GiB FAT32 ESP at `/boot` and an ext4 root filesystem
   - clones the repository to `/home/hursh/provision`
   - generates the profile hardware file under `system/source/hosts/`
   - installs the profile with `nixos-install --flake`
   - sets the `hursh` password

4. Reboot:

```bash
sudo reboot
```

5. Sign in to 1Password manually, then run `setup-authentication desktop` or `setup-authentication server`.

The boot loader is configured in `system/source/modules/system-boot.nix`.
The tracked hardware templates are placeholders and are replaced during installation.
The live ISO is only the installer environment.
The minimal ISO boots to a console; the graphical ISO boots GNOME or Plasma.
The installed desktop profile uses Hyprland.
The live ISO does not enable flakes by default; `NIX_CONFIG` enables `nix-command` and `flakes` for the root shell.

### Manual install

After partitioning a disk and mounting the root at `/mnt` and the ESP at `/mnt/boot`, run from the live environment:

```bash
sudo mkdir -p /mnt/home/hursh
sudo nix-shell -p git --run "git clone https://github.com/hurshb50/provision.git /mnt/home/hursh/provision"
sudo nixos-generate-config --root /mnt --show-hardware-config | sudo tee /mnt/home/hursh/provision/system/source/hosts/desktop-hardware.nix >/dev/null
sudo nixos-install --flake /mnt/home/hursh/provision/system#desktop --no-root-password
sudo nixos-enter --root /mnt -c 'chown -R hursh:users /home/hursh/provision'
sudo nixos-enter --root /mnt -c 'passwd hursh'
```

Use `server` in the profile paths on servers.

## Profiles

### Desktop

The desktop profile provides:

- Hyprland with Greetd and ReGreet
- Waybar status bar and Mako notifications
- Fuzzel launcher and Thunar file manager
- Vivaldi with vertical tabs, auto-hide UI, about:blank pages, and managed policies
- Ghostty terminal
- Neovim
- OpenCode
- Ubuntu Sans, Comic Code, Nunito, and Nerd Font Symbols
- Wallpapers, Hyprpaper, Hyprlock, Hypridle, and Hyprsunset
- Hyprscreenshot, Kooha, and Wdisplays
- SwayOSD for volume and brightness
- Overskride for Bluetooth
- Pwvucontrol for sound
- NetworkManager connection editor for network
- 1Password GUI and CLI
- 1Password SSH agent
- Docker

See [Hyprland](hyprland.md) for keybindings and tools.

### Server

The server profile provides:

- OpenSSH with key authentication
- Docker
- 1Password CLI
- Common tools such as `git`, `curl`, and `gh`

No desktop packages are installed.

## Authentication

Sign in to 1Password manually first.
Home Manager installs `setup-authentication` on `PATH`.
Then run the setup command:

```bash
setup-authentication desktop
setup-authentication server
```

The default GitHub token reference is `op://Personal/GitHub/token`.
Pass another reference as the second argument.
Set `GITHUB_TOKEN_REFERENCE` to override the default reference.

The default DeepSeek API key reference is `op://Personal/Deepseek/credential`.
Set `DEEPSEEK_API_KEY_REFERENCE` to override the default reference.
The desktop script writes the key to `~/.local/share/opencode/deepseek-token` for OpenCode.

The desktop script also creates or checks the `provision-personal` SSH key.
Set `SSH_KEY_VAULT` to override the `Personal` vault.
The desktop SSH config targets `~/.1password/agent.sock`.
Enable the 1Password SSH agent and keep 1Password unlocked.
Keep 1Password in the system tray.

The server script configures GitHub only.
It does not create or check SSH keys.

### 1Password sign-in

Desktop:

1. Sign in to the 1Password app.
2. Enable system authentication.
3. Enable CLI integration and the SSH agent in developer settings.
4. Confirm CLI access with `op vault list`.

Server first-time sign-in:

```bash
eval $(op account add --signin)
op vault list
```

Later sign-ins:

```bash
eval $(op signin)
```

Run `setup-authentication` in the same shell.
For non-interactive use, set `OP_SERVICE_ACCOUNT_TOKEN`.

## SSH

Desktop SSH keys live in 1Password.
The 1Password SSH agent signs requests.
The tracked `~/.ssh/config` routes `Host *` to `~/.1password/agent.sock`.
Desktop shells export `SSH_AUTH_SOCK` for `ssh-add -l`.

GitHub uses `gh`, not SSH.

The desktop key is Ed25519 and titled `provision-personal`.
All desktops share it from the `Personal` vault.
Add the public key to target hosts manually.

## Daily use

Pull the repository and rebuild:

```bash
cd ~/provision
git pull
sudo nixos-rebuild switch --flake ./system#desktop
```

For servers:

```bash
cd ~/provision
git pull
sudo nixos-rebuild switch --flake ./system#server
```

Update pinned flake inputs when needed:

```bash
cd ~/provision
nix flake update --flake ./system
sudo nixos-rebuild switch --flake ./system#desktop
```

Commit `system/flake.lock` after an intentional update.

## Rollback

List generations:

```bash
nixos-rebuild list-generations
```

Roll back one generation:

```bash
sudo nixos-rebuild switch --rollback
```

You can also select an older generation in the boot menu.

Garbage collection runs weekly automatically.
It keeps generations for 30 days.

Run manual collection:

```bash
sudo nix-collect-garbage --delete-older-than 30d
```

Docker group changes need a new login.
Log out and back in, or reboot.

## Checks

Check core services:

```bash
systemctl status docker
docker info
op vault list
gh auth status
```

Desktop checks:

```bash
ssh-add -l
hyprctl monitors
ls /etc/vivaldi/policies/managed
```

Manual desktop validation:

- Hyprland session starts.
- Wallpaper and Waybar appear.
- `Super+R` opens Fuzzel with Restart and Shut down entries.
- `Super+E` opens Thunar.
- `Super+L` locks and unlocks the session.
- `Super+S` takes screenshots; `Super+Shift+R` opens Kooha.
- Mako notifications and Overskride work.
- Pwvucontrol and network editor open from the launcher.
- Wdisplays arranges screens.
- Fonts render.
- Vivaldi policies and preferences exist.
- Vivaldi opens with vertical tabs and the custom theme.
- New tabs and startup use about:blank; settings open in a tab.
- Ghostty launches.
- Neovim launches in Ghostty.
- OpenCode launches with the DeepSeek provider configured.
- 1Password GUI and CLI work.
- SSH agent socket exists.
- Dotfiles and skills exist.

See [development](development.md) for virtual machine validation.

## Troubleshooting

- Docker permission denied: log out and back in.
- 1Password CLI signed out: sign in again.
- Desktop SSH failures: unlock 1Password and check the agent socket.
- Wrong disk layout: regenerate `system/source/hosts/desktop-hardware.nix` with `nixos-generate-config --show-hardware-config`.
- Reused home directories keep old app data.
- Profile mismatch: check the profile in the rebuild command.

The previous Ubuntu and `mise bootstrap` flow is retired.

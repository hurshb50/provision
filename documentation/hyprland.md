# Hyprland

The desktop profile uses Hyprland on Wayland.

## Preview in a virtual machine

For uncommitted changes, allow the dirty working tree:

```bash
PROVISION_ALLOW_DIRTY=1 mise -C development run test-end-to-end -- desktop
```

For a committed tree, omit the environment variable.

The command builds a disposable virtual machine.
It opens a QEMU window with Hyprland ready to use.

## First keybindings

The `Super` key is the Windows or Command key.

| Keys | Action |
| --- | --- |
| `Super + Return` | Open Ghostty |
| `Super + R` | Open Fuzzel launcher |
| `Super + E` | Open Thunar files |
| `Super + B` | Open Vivaldi |
| `Super + Q` | Close window |
| `Super + Space` | Toggle floating |
| `Super + F` | Toggle fullscreen |
| `Super + L` | Lock screen |
| `Super + N` | Dismiss notifications |
| `Super + Shift + M` | Power menu |

| Keys | Action |
| --- | --- |
| `Super + S` | Screenshot |
| `Super + Shift + S` | Screenshot all screens |
| `Super + Shift + R` | Open Kooha recorder |

| Keys | Action |
| --- | --- |
| `Super + 1..0` | Switch workspace |
| `Super + Shift + 1..0` | Move window |
| `Super + Arrows` | Focus window |
| `Super + Ctrl + Arrows` | Resize window |
| `Super + Left drag` | Move window |
| `Super + Right drag` | Resize window |

## Everyday tools

- Waybar: status bar on the primary monitor with workspaces, media, network, Bluetooth, volume, and clock.
- Mako: notification popups and small history.
- Fuzzel: app launcher.
- Thunar: file manager.
- Hyprpaper: wallpaper.
- Hyprlock: lock screen.
- Hypridle: auto-lock and screen off.
- Hyprsunset: night light schedule.
- Hyprpolkitagent: system password prompts.
- Hyprshutdown: graceful logout.

- Hyprscreenshot: screenshots with annotation.
- Kooha: screen recording.
- SwayOSD: volume and brightness popups.
- Overskride: Bluetooth manager.
- Pwvucontrol: sound settings.
- NetworkManager connection editor: network settings.
- Wdisplays: display arrangement.

## Configuration files

Configs live in `system/source/assets/dotfiles/desktop/.config/`.

- `hypr/hyprland.lua`: main Hyprland config.
- `hypr/hyprpaper.conf`: wallpaper.
- `hypr/hyprlock.conf`: lock screen.
- `hypr/hypridle.conf`: idle timing.
- `hypr/hyprsunset.conf`: night light.
- `waybar/config.json` and `style.css`: status bar.
- `.local/bin/waybar-primary`: starts Waybar on the primary monitor.
- `.local/bin/power-menu`: lock, log out, suspend, reboot, power off.
- `mako/config`: notifications.
- `fuzzel/fuzzel.ini`: app launcher.

## Reload changes

In the VM, edit a dotfile and run:

```bash
hyprctl reload
```

Restart individual tools after config changes:

```bash
pkill waybar && waybar-primary
pkill mako && mako
pkill hypridle && hypridle
```

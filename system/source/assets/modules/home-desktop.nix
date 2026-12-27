{ config, lib, pkgs, ... }:
let
  vivaldiSettings = pkgs.callPackage ../packages/vivaldi-settings.nix { };
  wallpaper = "file://${config.home.homeDirectory}/.local/share/backgrounds/horizontal-wallpaper.jpeg";
in
{
  imports = [ ./home-common.nix ];

  home.activation = {
    sshDirectory = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      run mkdir -p "$HOME/.ssh"
      run chmod 700 "$HOME/.ssh"
    '';

    vivaldiPreferences = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      run ${pkgs.bun}/bin/bun ${vivaldiSettings}/lib/scripts/vivaldi-settings.ts
    '';
  };

  home.file.".ssh/config".source = ../dotfiles/desktop/.ssh/config;
  home.sessionVariables.SSH_AUTH_SOCK = "${config.home.homeDirectory}/.1password/agent.sock";

  xdg.dataFile = {
    "backgrounds/horizontal-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/horizontal-wallpaper.jpeg;
    "backgrounds/vertical-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/vertical-wallpaper.jpeg;
  };

  xdg.configFile = {
    "ghostty/config".source = ../dotfiles/desktop/.config/ghostty/config;
    "zed/settings.json".source = ../dotfiles/desktop/.config/zed/settings.json;
    "zed/keymap.json".source = ../dotfiles/desktop/.config/zed/keymap.json;
    "zed/AGENTS.md".source = ../dotfiles/desktop/.config/zed/AGENTS.md;
  };

  xdg.mimeApps = {
    enable = true;
    defaultApplications = {
      "application/pdf" = "vivaldi-stable.desktop";
      "image/*" = "vivaldi-stable.desktop";
    };
  };

  # Ported from the previous Ubuntu GNOME settings script.
  #
  # Yaru-sage-dark is built by nixpkgs yaru-theme (sage is a default accent
  # colour), but requires the desktop system to install pkgs.yaru-theme and
  # enable dconf. Ubuntu Sans, Comic Code Ligatures, Nunito, and Nerd Font
  # Symbols are installed by system/source/assets/modules/system-desktop.nix.
  #
  # Extension-dependent keys below need the dash-to-dock and ding extension
  # schemas installed and the extensions enabled by the desktop system.
  #
  # Omitted because the key is absent from the target schemas:
  # - org.gnome.desktop.peripherals.touchpad disable-while-typing-timeout
  # - org.gnome.mutter experimental-features (removed in Mutter 51)
  dconf.settings = {
    "org/gnome/desktop/interface" = {
      accent-color = "red";
      clock-format = "24h";
      clock-show-date = false;
      clock-show-seconds = false;
      clock-show-weekday = false;
      color-scheme = "prefer-dark";
      cursor-theme = "Yaru";
      enable-hot-corners = false;
      font-name = "Ubuntu Sans 11";
      gtk-theme = "Yaru-sage-dark";
      icon-theme = "Yaru-sage-dark";
      monospace-font-name = "Ubuntu Sans Mono 11";
      show-battery-percentage = false;
    };

    "org/gnome/Console" = {
      custom-font = "Comic Code Ligatures 12";
      use-system-font = false;
    };

    "org/gnome/desktop/background" = {
      picture-options = "zoom";
      picture-uri = wallpaper;
      picture-uri-dark = wallpaper;
    };

    "org/gnome/desktop/input-sources" = {
      xkb-options = [ "caps:swapescape" ];
    };

    "org/gnome/desktop/app-folders" = {
      folder-children = [ ];
    };

    "org/gnome/shell" = {
      app-picker-layout = lib.hm.gvariant.mkEmptyArray "a{sv}";
      favorite-apps = [ ];
      last-selected-power-profile = "performance";
    };

    "org/gnome/shell/extensions/dash-to-dock" = {
      autohide = true;
      autohide-in-fullscreen = false;
      background-opacity = 0.8;
      click-action = "focus-or-appspread";
      dash-max-icon-size = 48;
      dock-fixed = false;
      dock-position = "BOTTOM";
      extend-height = false;
      hot-keys = true;
      icon-size-fixed = true;
      isolate-locations = true;
      isolate-monitors = false;
      isolate-workspaces = false;
      middle-click-action = "launch";
      multi-monitor = false;
      preferred-monitor = -2;
      preferred-monitor-by-connector = "primary";
      running-indicator-dominant-color = false;
      running-indicator-style = "DOTS";
      scroll-action = "switch-workspace";
      scroll-switch-workspace = true;
      shift-click-action = "launch";
      shift-middle-click-action = "minimize";
      show-mounts = false;
      show-mounts-network = false;
      show-mounts-only-mounted = true;
      show-trash = false;
      transparency-mode = "DEFAULT";
      workspace-agnostic-urgent-windows = true;
    };

    "org/gnome/desktop/peripherals/touchpad" = {
      accel-profile = "default";
      disable-while-typing = true;
      natural-scroll = true;
      speed = 0.0;
      tap-to-click = true;
    };

    "org/gnome/desktop/peripherals/mouse" = {
      accel-profile = "default";
      natural-scroll = false;
      speed = 0.0;
    };

    "org/gnome/desktop/wm/preferences" = {
      action-double-click-titlebar = "toggle-maximize";
      action-middle-click-titlebar = "lower";
      action-right-click-titlebar = "menu";
      button-layout = ":minimize,maximize,close";
      focus-mode = "click";
      num-workspaces = 1;
    };

    "org/gnome/mutter" = {
      dynamic-workspaces = false;
    };

    "org/gnome/desktop/session" = {
      idle-delay = lib.hm.gvariant.mkUint32 0;
    };

    "org/gnome/desktop/screensaver" = {
      lock-delay = lib.hm.gvariant.mkUint32 0;
      picture-options = "zoom";
      picture-uri = wallpaper;
    };

    "org/gnome/settings-daemon/plugins/color" = {
      night-light-enabled = true;
      night-light-schedule-automatic = false;
    };

    "org/gnome/settings-daemon/plugins/power" = {
      idle-dim = true;
      power-saver-profile-on-low-battery = false;
      sleep-inactive-ac-timeout = 3600;
      sleep-inactive-ac-type = "nothing";
      sleep-inactive-battery-type = "nothing";
    };

    "org/gnome/desktop/calendar" = {
      show-weekdate = false;
    };

    "org/gnome/desktop/notifications" = {
      show-banners = true;
    };

    "org/gnome/desktop/sound" = {
      event-sounds = true;
      input-feedback-sounds = true;
    };

    "org/gnome/shell/extensions/ding" = {
      icon-size = "small";
      show-home = false;
      show-trash = false;
      start-corner = "bottom-right";
    };
  };
}

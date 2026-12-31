{ config, lib, pkgs, ... }:
let
  vivaldiSettings = pkgs.callPackage ../packages/vivaldi-settings.nix { };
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

  home.file = {
    ".local/bin/waybar-primary" = {
      executable = true;
      source = ../dotfiles/desktop/.local/bin/waybar-primary;
    };
    ".ssh/config".source = ../dotfiles/desktop/.ssh/config;
  };
  home.sessionVariables.SSH_AUTH_SOCK = "${config.home.homeDirectory}/.1password/agent.sock";

  services.hyprpolkitagent.enable = true;

  home.pointerCursor = {
    enable = true;
    gtk.enable = true;
    name = "Yaru";
    package = pkgs.yaru-theme;
    size = 24;
  };

  gtk = {
    enable = true;
    colorScheme = "dark";
    font = {
      name = "Nunito";
      size = 11;
    };
    gtk3.theme = {
      name = "Yaru-sage-dark";
      package = pkgs.yaru-theme;
    };
    iconTheme = {
      name = "Yaru-sage-dark";
      package = pkgs.yaru-theme;
    };
  };

  xdg.dataFile = {
    "applications/thunar-bulk-rename.desktop".text = ''
      [Desktop Entry]
      Hidden=true
    '';
    "applications/thunar-settings.desktop".text = ''
      [Desktop Entry]
      Hidden=true
    '';
    "backgrounds/horizontal-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/horizontal-wallpaper.jpeg;
    "backgrounds/vertical-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/vertical-wallpaper.jpeg;
  };

  xdg.configFile = {
    "fuzzel/fuzzel.ini".source = ../dotfiles/desktop/.config/fuzzel/fuzzel.ini;
    "ghostty/config".source = ../dotfiles/desktop/.config/ghostty/config;
    "hypr/hyprland.lua".source = ../dotfiles/desktop/.config/hypr/hyprland.lua;
    "hypr/hyprlock.conf".source = ../dotfiles/desktop/.config/hypr/hyprlock.conf;
    "hypr/hyprpaper.conf".source = ../dotfiles/desktop/.config/hypr/hyprpaper.conf;
    "hypr/hyprsunset.conf".source = ../dotfiles/desktop/.config/hypr/hyprsunset.conf;
    "mako/config".source = ../dotfiles/desktop/.config/mako/config;
    "waybar/config.json".source = ../dotfiles/desktop/.config/waybar/config.json;
    "waybar/style.css".source = ../dotfiles/desktop/.config/waybar/style.css;
    "zed/settings.json".source = ../dotfiles/desktop/.config/zed/settings.json;
    "zed/keymap.json".source = ../dotfiles/desktop/.config/zed/keymap.json;
    "zed/AGENTS.md".source = ../dotfiles/desktop/.config/zed/AGENTS.md;
  };

  xdg.mimeApps = {
    enable = true;
    defaultApplications = {
      "application/pdf" = "vivaldi-stable.desktop";
      "image/*" = "vivaldi-stable.desktop";
      "inode/directory" = "thunar.desktop";
    };
  };
}

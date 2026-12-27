{ pkgs, ... }:
{
  services.desktopManager.gnome.enable = true;
  services.displayManager.gdm.enable = true;
  programs.dconf.enable = true;

  # System-level GSettings defaults; user dconf values live in Home Manager.
  services.desktopManager.gnome.extraGSettingsOverrides = ''
    [org.gnome.shell]
    enabled-extensions=['dash-to-dock@micxgx.gmail.com', 'ding@rastersoft.com']
  '';

  environment.gnome.excludePackages = with pkgs; [
    baobab
    decibels
    epiphany
    gnome-calculator
    gnome-calendar
    gnome-characters
    gnome-clocks
    gnome-connections
    gnome-console
    gnome-contacts
    gnome-extensions-app
    gnome-font-viewer
    gnome-logs
    gnome-maps
    gnome-music
    gnome-system-monitor
    gnome-tecla
    gnome-text-editor
    gnome-tour
    gnome-user-docs
    gnome-weather
    loupe
    papers
    seahorse
    showtime
    simple-scan
    snapshot
    yelp
  ];

  xdg.terminal-exec = {
    enable = true;
    settings = {
      GNOME = [ "com.mitchellh.ghostty.desktop" ];
      default = [ "com.mitchellh.ghostty.desktop" ];
    };
  };

  environment.systemPackages = with pkgs; [
    ghostty
    gnomeExtensions.dash-to-dock
    # DING is named desktop-icons-ng-ding in nixpkgs.
    gnomeExtensions.desktop-icons-ng-ding
    hydrapaper
    vivaldi
    yaru-theme
    zed-editor
  ];

  environment.etc = {
    "vivaldi/policies/managed/extensions.json".source = ../policies/desktop/vivaldi-extensions.json;
    "vivaldi/policies/managed/policies.json".source = ../policies/common/vivaldi-policies.json;
  };

  fonts.packages = [
    pkgs.nunito
    pkgs.ubuntu-sans
    (pkgs.callPackage ../packages/comic-code.nix { })
    (pkgs.callPackage ../packages/nerd-font-symbols.nix { })
  ];

  programs._1password-gui = {
    customAllowedBrowsers = [ "vivaldi-bin" ];
    enable = true;
    polkitPolicyOwners = [ "hursh" ];
  };
}

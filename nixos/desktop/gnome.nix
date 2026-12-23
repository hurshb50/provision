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

  environment.systemPackages = with pkgs; [
    gnomeExtensions.dash-to-dock
    # DING is named desktop-icons-ng-ding in nixpkgs.
    gnomeExtensions.desktop-icons-ng-ding
    hydrapaper
    yaru-theme
  ];
}

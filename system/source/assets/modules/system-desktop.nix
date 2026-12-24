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
    brave
    gnomeExtensions.dash-to-dock
    # DING is named desktop-icons-ng-ding in nixpkgs.
    gnomeExtensions.desktop-icons-ng-ding
    hydrapaper
    yaru-theme
    zed-editor
  ];

  environment.etc = {
    "brave/policies/managed/mise.json".source = ../policies/common/brave-policies.json;
    "brave/policies/managed/mise-extensions.json".source = ../policies/desktop/brave-extensions.json;
  };

  fonts.packages = [
    pkgs.atkinson-hyperlegible-next
    pkgs.ubuntu-sans
    (pkgs.callPackage ../packages/comic-code.nix { })
    (pkgs.callPackage ../packages/nerd-font-symbols.nix { })
  ];

  programs._1password-gui = {
    enable = true;
    polkitPolicyOwners = [ "hursh" ];
  };
}

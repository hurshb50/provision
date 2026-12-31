{ ... }:
{
  imports = [
    ./desktop-hardware.nix
    ../modules/system-boot.nix
    ../modules/system-common.nix
    ../modules/system-desktop.nix
  ];

  networking.hostName = "desktop";

  home-manager.users.hursh = import ../modules/home-desktop.nix;
}

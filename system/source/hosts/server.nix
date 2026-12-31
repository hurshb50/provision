{ ... }:
{
  imports = [
    ./server-hardware.nix
    ../modules/system-boot.nix
    ../modules/system-common.nix
    ../modules/system-server.nix
  ];

  networking.hostName = "server";

  home-manager.users.hursh = import ../modules/home-common.nix;
}

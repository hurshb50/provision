{ inputs }:
{
  profile,
  hostName,
  username,
}:
let
  inherit (inputs) nixpkgs home-manager;

  hostConfiguration =
    if profile == "desktop" then
      ../../hosts/desktop/hardware-configuration.nix
    else
      ../../hosts/server/hardware-configuration.nix;

  profileModule = if profile == "desktop" then ../../nixos/desktop.nix else ../../nixos/server.nix;

  homeModule = if profile == "desktop" then ../../home/desktop.nix else ../../home/common.nix;
in
nixpkgs.lib.nixosSystem {
  system = "x86_64-linux";
  specialArgs = {
    inherit
      inputs
      profile
      hostName
      username
      ;
  };
  modules = [
    hostConfiguration
    ../../nixos/common.nix
    profileModule
    home-manager.nixosModules.home-manager
    {
      home-manager = {
        useGlobalPkgs = true;
        useUserPackages = true;
        extraSpecialArgs = {
          inherit
            inputs
            profile
            hostName
            username
            ;
        };
        users.${username} = homeModule;
      };
    }
  ];
}

{
  description = "NixOS machine configuration for desktop and server profiles";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.11";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      home-manager,
      ...
    }@inputs:
    let
      mkSystem = host: nixpkgs.lib.nixosSystem {
        system = "x86_64-linux";
        modules = [
          host
          home-manager.nixosModules.home-manager
        ];
      };
    in
    {
      nixosConfigurations = {
        desktop = mkSystem ./source/hosts/desktop.nix;
        server = mkSystem ./source/hosts/server.nix;
      };
      checks = import ./source/tests/checks.nix { inherit nixpkgs self home-manager; };
    };
}

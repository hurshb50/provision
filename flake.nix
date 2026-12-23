{
  description = "NixOS machine provisioning for desktop and server profiles";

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
      mkSystem = import ./nix/lib/mk-system.nix { inherit inputs; };
      desktop = mkSystem {
        profile = "desktop";
        hostName = "desktop";
        username = "hursh";
      };
      server = mkSystem {
        profile = "server";
        hostName = "server";
        username = "hursh";
      };
    in
    {
      nixosConfigurations = {
        inherit desktop server;
      };
      checks = import ./nix/checks.nix { inherit nixpkgs self home-manager; };
      formatter.x86_64-linux = nixpkgs.legacyPackages.x86_64-linux.nixfmt-rfc-style;
    };
}

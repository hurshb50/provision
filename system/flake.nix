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
      pkgs = nixpkgs.legacyPackages.x86_64-linux;
      installNixos = pkgs.callPackage ./source/packages/install-nixos.nix { };
    in
    {
      nixosConfigurations = {
        desktop = mkSystem ./source/hosts/desktop.nix;
        server = mkSystem ./source/hosts/server.nix;
      };
      checks = import ./source/tests/checks.nix { inherit nixpkgs self home-manager; };
      packages.x86_64-linux = {
        install-nixos = installNixos;
        vm-ovmf = pkgs.OVMF.fd;
        vm-qemu = pkgs.qemu_full;
      };
      apps.x86_64-linux.install = {
        type = "app";
        program = "${installNixos}/bin/install-nixos";
      };
    };
}

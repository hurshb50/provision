{ pkgs, ... }:
{
  fonts.packages = [
    pkgs.ubuntu-sans
    (pkgs.callPackage ../../nix/packages/comic-code.nix { })
    (pkgs.callPackage ../../nix/packages/nerd-font-symbols.nix { })
  ];
}

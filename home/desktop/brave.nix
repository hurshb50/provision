{ lib, pkgs, ... }:
let
  braveSettings = pkgs.callPackage ../../nix/packages/brave-settings.nix { };
in
{
  home.activation.bravePreferences = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    run ${pkgs.bun}/bin/bun ${braveSettings}/lib/scripts/brave-settings.ts
  '';
}

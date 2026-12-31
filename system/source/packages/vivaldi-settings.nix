{ stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "vivaldi-settings";
  version = "unversioned";

  src = ../.;
  dontUnpack = true;

  installPhase = ''
    runHook preInstall
    install -Dm444 $src/scripts/vivaldi-settings.ts $out/lib/scripts/vivaldi-settings.ts
    install -Dm444 $src/modules/vivaldi-settings.ts $out/lib/modules/vivaldi-settings.ts
    runHook postInstall
  '';

  meta = {
    description = "Vivaldi preferences activation script";
    platforms = [ "x86_64-linux" ];
  };
}

{ stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "brave-settings";
  version = "unversioned";

  src = ../../provisioning/source;
  dontUnpack = true;

  installPhase = ''
    runHook preInstall
    install -Dm444 $src/scripts/brave-settings.ts $out/lib/scripts/brave-settings.ts
    install -Dm444 $src/modules/brave-settings.ts $out/lib/modules/brave-settings.ts
    runHook postInstall
  '';

  meta = {
    description = "Brave preferences activation script";
    platforms = [ "x86_64-linux" ];
  };
}

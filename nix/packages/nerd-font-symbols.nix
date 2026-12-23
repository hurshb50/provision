{ stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "nerd-font-symbols";
  version = "unversioned";

  src = ../../provisioning/dotfiles/desktop/.local/share/fonts/nerd-fonts-symbols;
  dontUnpack = true;

  installPhase = ''
    runHook preInstall
    install -Dm444 -t $out/share/fonts/opentype/nerd-font-symbols \
      $src/symbols-nerd-font-mono-regular.otf \
      $src/symbols-nerd-font-regular.otf
    runHook postInstall
  '';

  meta = {
    description = "Nerd Font Symbols fonts";
    platforms = [ "x86_64-linux" ];
  };
}

{ stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "comic-code";
  version = "unversioned";

  src = ../../provisioning/dotfiles/desktop/.local/share/fonts/comic-code;
  dontUnpack = true;

  installPhase = ''
    runHook preInstall
    install -Dm444 -t $out/share/fonts/opentype/comic-code \
      $src/ComicCodeLigatures-Bold.otf \
      $src/ComicCodeLigatures-BoldItalic.otf \
      $src/ComicCodeLigatures-Italic.otf \
      $src/ComicCodeLigatures-Medium.otf \
      $src/ComicCodeLigatures-MediumItalic.otf \
      $src/ComicCodeLigatures-Regular.otf
    runHook postInstall
  '';

  meta = {
    description = "Comic Code Ligatures fonts";
    platforms = [ "x86_64-linux" ];
  };
}

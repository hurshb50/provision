{ stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "comic-code";
  version = "unversioned";

  src = ../dotfiles/desktop/.local/share/fonts/comic-code;
  dontUnpack = true;

  installPhase = ''
    runHook preInstall
    install -Dm444 -t $out/share/fonts/opentype/comic-code \
      $src/comic-code-ligatures-bold.otf \
      $src/comic-code-ligatures-bold-italic.otf \
      $src/comic-code-ligatures-italic.otf \
      $src/comic-code-ligatures-medium.otf \
      $src/comic-code-ligatures-medium-italic.otf \
      $src/comic-code-ligatures-regular.otf
    runHook postInstall
  '';

  meta = {
    description = "Comic Code Ligatures fonts";
    platforms = [ "x86_64-linux" ];
  };
}

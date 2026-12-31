{ bun, makeWrapper, stdenvNoCC }:
stdenvNoCC.mkDerivation {
  pname = "setup-authentication";
  version = "unversioned";

  src = ../.;
  dontUnpack = true;
  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    install -Dm444 $src/scripts/setup-authentication.ts $out/lib/scripts/setup-authentication.ts
    install -Dm444 $src/modules/terminal.ts $out/lib/modules/terminal.ts
    install -Dm444 $src/modules/log.ts $out/lib/modules/log.ts
    makeWrapper ${bun}/bin/bun $out/bin/setup-authentication \
      --add-flags $out/lib/scripts/setup-authentication.ts
    runHook postInstall
  '';

  meta = {
    description = "GitHub, SSH, and OpenCode authentication setup script";
    platforms = [ "x86_64-linux" ];
  };
}

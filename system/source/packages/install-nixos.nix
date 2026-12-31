{
  lib,
  bun,
  coreutils,
  dosfstools,
  e2fsprogs,
  git,
  gptfdisk,
  makeWrapper,
  parted,
  stdenvNoCC,
  util-linux,
}:
let
  runtimeBinaries = [
    coreutils
    dosfstools
    e2fsprogs
    git
    gptfdisk
    parted
    util-linux
  ];
in
stdenvNoCC.mkDerivation {
  pname = "install-nixos";
  version = "unversioned";

  src = ../.;
  dontUnpack = true;
  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall
    install -Dm444 $src/scripts/install-nixos.ts $out/lib/scripts/install-nixos.ts
    install -Dm444 $src/modules/install-nixos.ts $out/lib/modules/install-nixos.ts
    install -Dm444 $src/modules/terminal.ts $out/lib/modules/terminal.ts
    install -Dm444 $src/modules/log.ts $out/lib/modules/log.ts
    makeWrapper ${bun}/bin/bun $out/bin/install-nixos \
      --add-flags $out/lib/scripts/install-nixos.ts \
      --prefix PATH : ${lib.makeBinPath runtimeBinaries}
    runHook postInstall
  '';

  meta = {
    description = "NixOS installer for provision profiles";
    platforms = [ "x86_64-linux" ];
  };
}

{
  lib,
  gcc16Stdenv,
  fetchFromGitHub,
  cmake,
  pkg-config,
  cairo,
  hyprtoolkit,
  hyprutils,
  libdrm,
  libpng,
  libxkbcommon,
  pixman,
  makeBinaryWrapper,
  wl-clipboard,
  libnotify,
}:

gcc16Stdenv.mkDerivation (finalAttrs: {
  pname = "hyprscreenshot";
  version = "0.1.1";

  src = fetchFromGitHub {
    owner = "hyprwm";
    repo = "hyprscreenshot";
    tag = "v${finalAttrs.version}";
    hash = "sha256-tBQCaDBSXYaR/yCD2dV+55LHEvevulH0VcyAKAs5BOU=";
  };

  nativeBuildInputs = [
    cmake
    pkg-config
    makeBinaryWrapper
  ];

  buildInputs = [
    cairo
    hyprtoolkit
    hyprutils
    libdrm
    libpng
    libxkbcommon
    pixman
  ];

  strictDeps = true;

  postFixup = ''
    wrapProgram $out/bin/hyprscreenshot \
      --prefix PATH : ${
        lib.makeBinPath [
          wl-clipboard
          libnotify
        ]
      }
  '';

  meta = {
    description = "Screenshot utility for Wayland";
    platforms = [ "x86_64-linux" ];
  };
})

{
  lib,
  gcc16Stdenv,
  fetchFromGitHub,
  cmake,
  pkg-config,
  hyprwayland-scanner,
  abseil-cpp,
  aquamarine,
  gtest,
  hyprgraphics,
  hyprlang,
  hyprutils,
  iniparser,
  libgbm,
  libxkbcommon,
  wayland-scanner,
  wayland-protocols,
}:

gcc16Stdenv.mkDerivation (finalAttrs: {
  pname = "hyprtoolkit";
  version = "0.9.0";

  src = fetchFromGitHub {
    owner = "hyprwm";
    repo = "hyprtoolkit";
    tag = "v${finalAttrs.version}";
    hash = "sha256-KqnPj15adIUNtD7LwJlPkgAt4LogIV5TPc2EjbbGdG0=";
  };

  nativeBuildInputs = [
    cmake
    pkg-config
    hyprwayland-scanner
    wayland-scanner
  ];

  propagatedBuildInputs = [
    aquamarine
    hyprgraphics
    hyprutils
  ];

  buildInputs = [
    abseil-cpp
    gtest
    hyprlang
    iniparser
    libgbm
    libxkbcommon
    wayland-protocols
    wayland-scanner
  ];

  meta = {
    description = "Wayland-native GUI toolkit";
    platforms = [ "x86_64-linux" ];
  };
})

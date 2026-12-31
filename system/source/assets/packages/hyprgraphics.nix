{
  lib,
  gcc16Stdenv,
  fetchFromGitHub,
  cmake,
  pkg-config,
  cairo,
  file,
  freefont_ttf,
  giflib,
  hyprutils,
  libGL,
  libdrm,
  libjpeg,
  libjxl,
  librsvg,
  libspng,
  libwebp,
  makeFontsConf,
  pango,
}:

gcc16Stdenv.mkDerivation (finalAttrs: {
  pname = "hyprgraphics";
  version = "0.9.0";

  src = fetchFromGitHub {
    owner = "hyprwm";
    repo = "hyprgraphics";
    tag = "v${finalAttrs.version}";
    hash = "sha256-K3WFTR5hacIUCPsOskmv60CYUO7yzChZ9zZuozNYCJ0=";
  };

  nativeBuildInputs = [
    cmake
    pkg-config
  ];

  propagatedBuildInputs = [
    cairo
    hyprutils
    libGL
    pango
  ];

  buildInputs = [
    file
    giflib
    libdrm
    libjpeg
    libjxl
    librsvg
    libspng
    libwebp
  ];

  outputs = [
    "out"
    "dev"
  ];

  doCheck = true;

  preCheck = ''
    export FONTCONFIG_FILE=${
      makeFontsConf {
        fontDirectories = [ freefont_ttf ];
      }
    }
    export XDG_CACHE_HOME="$TMPDIR"
  '';

  strictDeps = true;

  cmakeBuildType = "RelWithDebInfo";

  meta = {
    description = "Graphics library for the Hypr ecosystem";
    platforms = [ "x86_64-linux" ];
  };
})

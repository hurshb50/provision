{ pkgs, ... }:
let
  hyprgraphics = pkgs.callPackage ../packages/hyprgraphics.nix { };
  hyprtoolkit = pkgs.callPackage ../packages/hyprtoolkit.nix { inherit hyprgraphics; };
  hyprscreenshot = pkgs.callPackage ../packages/hyprscreenshot.nix { inherit hyprtoolkit; };
in
{
  hardware.graphics.enable = true;
  hardware.bluetooth = {
    enable = true;
    powerOnBoot = true;
  };

  networking.networkmanager.enable = true;

  services.pipewire = {
    enable = true;
    alsa.enable = true;
    alsa.support32Bit = true;
    pulse.enable = true;
  };
  security.rtkit.enable = true;

  services.upower.enable = true;
  services.power-profiles-daemon.enable = true;

  systemd.services.power-profiles-performance = {
    wantedBy = [ "graphical.target" ];
    after = [ "power-profiles-daemon.service" ];
    requires = [ "power-profiles-daemon.service" ];
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      ExecStart = "${pkgs.writeShellScript "power-profiles-performance" ''
        if ${pkgs.power-profiles-daemon}/bin/powerprofilesctl list | grep -q 'performance:'; then
          exec ${pkgs.power-profiles-daemon}/bin/powerprofilesctl set performance
        fi
      ''}";
    };
  };

  services.udisks2.enable = true;
  services.gvfs.enable = true;
  services.tumbler.enable = true;
  programs.thunar.enable = true;

  programs.hyprland = {
    enable = true;
    xwayland.enable = true;
  };

  security.pam.services.hyprlock = { };

  services.displayManager.regreet = {
    enable = true;
    font = {
      name = "Nunito";
      package = pkgs.nunito;
      size = 16;
    };
  };

  xdg.portal.config.hyprland.default = [ "hyprland" "gtk" ];
  xdg.terminal-exec = {
    enable = true;
    settings.default = [ "com.mitchellh.ghostty.desktop" ];
  };

  environment.sessionVariables = {
    NIXOS_OZONE_WL = "1";
    XCURSOR_THEME = "Yaru";
    XCURSOR_SIZE = "24";
  };

  users.users.hursh.extraGroups = [
    "render"
    "video"
  ];

  environment.systemPackages = with pkgs; [
    brightnessctl
    fuzzel
    ghostty
    hypridle
    hyprlock
    hyprpaper
    hyprscreenshot
    hyprshutdown
    hyprsunset
    jq
    libnotify
    mako
    networkmanagerapplet
    overskride
    playerctl
    pwvucontrol
    swayosd
    vivaldi
    waybar
    wl-clipboard
    wl-screenrec
    yaru-theme
    zed-editor
  ];

  environment.etc = {
    "vivaldi/policies/managed/extensions.json".source = ../policies/desktop/vivaldi-extensions.json;
    "vivaldi/policies/managed/policies.json".source = ../policies/common/vivaldi-policies.json;
  };

  fonts.packages = [
    pkgs.nunito
    pkgs.ubuntu-sans
    (pkgs.callPackage ../packages/comic-code.nix { })
    (pkgs.callPackage ../packages/nerd-font-symbols.nix { })
  ];

  programs._1password-gui = {
    customAllowedBrowsers = [ "vivaldi-bin" ];
    enable = true;
    polkitPolicyOwners = [ "hursh" ];
  };
}

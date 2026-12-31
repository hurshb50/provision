{ pkgs, ... }:
{
  documentation.nixos.enable = false;
  i18n.defaultLocale = "en_US.UTF-8";
  system.stateVersion = "26.11";

  # Unfree allowlist matches package pnames, not attribute names.
  nixpkgs.config.allowUnfreePackages = [
    "1password"
    "1password-cli"
    "vivaldi"
  ];

  # Password stays unset in git; use `passwd` on the machine.
  users.users.hursh = {
    isNormalUser = true;
    extraGroups = [
      "docker"
      "wheel"
    ];
  };

  # NixOS provides the OpenSSH client and ssh_config via programs.ssh.
  programs.ssh.package = pkgs.openssh;

  programs._1password.enable = true;

  # Expose system bash-completion files to Home Manager bash completion.
  environment.pathsToLink = [ "/share/bash-completion" ];

  environment.systemPackages = with pkgs; [
    bun
    cacert
    curl
    git
    git-lfs
    unzip
    xz
  ];

  virtualisation.docker.enable = true;

  nix = {
    gc = {
      automatic = true;
      dates = "weekly";
      options = "--delete-older-than 30d";
    };

    settings = {
      experimental-features = [
        "nix-command"
        "flakes"
      ];
      auto-optimise-store = true;
    };
  };

  home-manager = {
    useGlobalPkgs = true;
    useUserPackages = true;
  };
}

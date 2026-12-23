{
  pkgs,
  hostName,
  username,
  ...
}:
{
  imports = [
    ./modules/docker.nix
    ./modules/nix-gc.nix
    ./modules/one-password-cli.nix
  ];

  i18n.defaultLocale = "en_US.UTF-8";
  networking.hostName = hostName;
  system.stateVersion = "26.11";

  # Unfree allowlist matches package pnames, not attribute names.
  nixpkgs.config.allowUnfreePackages = [
    "1password"
    "1password-cli"
  ];

  # Password stays unset in git; use `passwd` on the machine.
  users.users.${username} = {
    isNormalUser = true;
    extraGroups = [ "wheel" ];
  };

  # NixOS provides the OpenSSH client and ssh_config via programs.ssh.
  programs.ssh.package = pkgs.openssh;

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
}

{
  config,
  lib,
  pkgs,
  inputs,
  profile,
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

  nixpkgs.config.allowUnfreePackages = [
    "_1password"
    "_1password-cli"
    "_1password-gui"
  ];

  users.users.${username} = {
    isNormalUser = true;
    extraGroups = [ "wheel" ];
  };

  programs.ssh.enable = true;

  environment.systemPackages = with pkgs; [
    curl
    git
    git-lfs
    unzip
    xz
  ];
}

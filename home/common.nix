{ pkgs, ... }:
{
  imports = [ ./modules/bash.nix ];

  home.stateVersion = "26.11";

  home.packages = with pkgs; [
    gh
    fzf
    zoxide
    oh-my-posh
    blesh
    mise
  ];

  home.file = {
    ".gitconfig".source = ../provisioning/dotfiles/common/.gitconfig;
    ".blerc".source = ../provisioning/dotfiles/common/.blerc;
    ".agents/skills" = {
      source = ../provisioning/dotfiles/common/.agents/skills;
      recursive = true;
    };
  };

  xdg.configFile."oh-my-posh/oh-my-posh.toml".source =
    ../provisioning/dotfiles/common/.config/oh-my-posh/oh-my-posh.toml;
}

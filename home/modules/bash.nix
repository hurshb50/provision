{ config, pkgs, ... }:
{
  programs.bash = {
    enable = true;
    enableCompletion = true;

    historySize = 10000;
    historyFileSize = 100000;
    historyControl = [ "ignoreboth" ];

    shellOptions = [
      "histappend"
      "extglob"
      "globstar"
      "checkjobs"
      "checkwinsize"
    ];

    shellAliases = {
      ls = "ls -lAh --color=auto";
    };

    initExtra = ''
      export PATH="$HOME/.local/bin:$PATH"

      source ${pkgs.blesh}/share/blesh/ble.sh --attach=none

      eval "$(${pkgs.oh-my-posh}/bin/oh-my-posh init bash --config ${config.xdg.configHome}/oh-my-posh/oh-my-posh.toml)"
      eval "$(${pkgs.zoxide}/bin/zoxide init bash --cmd cd)"

      stty -ixon

      eval "$(${pkgs.fzf}/bin/fzf --bash)"

      ble-attach
      clear
    '';
  };
}

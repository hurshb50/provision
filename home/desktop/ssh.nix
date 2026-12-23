{ config, lib, ... }:
{
  home.file.".ssh/config".source = ../../provisioning/dotfiles/desktop/.ssh/config;
  home.sessionVariables.SSH_AUTH_SOCK = "${config.home.homeDirectory}/.1password/agent.sock";

  home.activation.sshDirectory = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    run mkdir -p "$HOME/.ssh"
    run chmod 700 "$HOME/.ssh"
  '';
}

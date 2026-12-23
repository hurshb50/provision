{ lib, ... }:
{
  home.file.".ssh/config".source =
    ../../provisioning/dotfiles/desktop/.ssh/config;

  home.activation.sshDirectory = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    run mkdir -p "$HOME/.ssh"
    run chmod 700 "$HOME/.ssh"
  '';
}

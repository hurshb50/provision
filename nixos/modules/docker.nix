{ username, ... }:
{
  virtualisation.docker.enable = true;

  # Group changes take effect after logging in again.
  users.users.${username}.extraGroups = [ "docker" ];
}

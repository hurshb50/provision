{
  flake,
  profile,
  username,
  publicKey,
}:
let
  base = flake.nixosConfigurations.${profile};

  autoLogin =
    if profile == "desktop" then
      {
        services.greetd.settings.initial_session = {
          command = "${base.config.programs.hyprland.package}/bin/start-hyprland";
          user = username;
        };
      }
    else
      { };

  system = base.extendModules {
    modules = [
      {
        services.openssh = {
          enable = true;
          openFirewall = true;
        };

        security.sudo.wheelNeedsPassword = false;

        users.users.${username}.openssh.authorizedKeys.keys = [ publicKey ];

        virtualisation.vmVariant = {
          virtualisation.memorySize = if profile == "desktop" then 4096 else 2048;
          virtualisation.cores = 2;
          virtualisation.diskSize = 4096;
        };
      }
      autoLogin
    ];
  };
in
system.config.system.build.vm

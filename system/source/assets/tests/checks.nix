{ nixpkgs, self, home-manager }:
{
  x86_64-linux = {
    desktop-evaluation = self.nixosConfigurations.desktop.config.system.build.toplevel;
    desktop-virtual-machine = import ./desktop-virtual-machine.nix {
      inherit nixpkgs home-manager;
    };
    server-evaluation = self.nixosConfigurations.server.config.system.build.toplevel;
    server-virtual-machine = import ./server-virtual-machine.nix {
      inherit nixpkgs home-manager;
    };
  };
}

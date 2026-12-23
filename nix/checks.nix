{ nixpkgs, self }:
{
  x86_64-linux = {
    desktop-eval = self.nixosConfigurations.desktop.config.system.build.toplevel;
    server-eval = self.nixosConfigurations.server.config.system.build.toplevel;
    server-vm = import ./tests/server-vm.nix {
      inherit nixpkgs;
      home-manager = self.inputs.home-manager;
    };
  };
}

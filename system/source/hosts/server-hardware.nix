# Template hardware configuration.
# Replace with `nixos-generate-config` output for the real machine.
{ ... }:
{
  fileSystems."/" = {
    device = "/dev/disk/by-label/nixos";
    fsType = "ext4";
  };

  swapDevices = [ ];
}

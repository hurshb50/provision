{ ... }:
{
  xdg.configFile = {
    "zed/settings.json".source =
      ../../provisioning/dotfiles/desktop/.config/zed/settings.json;
    "zed/keymap.json".source =
      ../../provisioning/dotfiles/desktop/.config/zed/keymap.json;
    "zed/AGENTS.md".source =
      ../../provisioning/dotfiles/desktop/.config/zed/AGENTS.md;
  };
}

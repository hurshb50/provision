{ config, lib, pkgs, ... }:
let
  vivaldiSettings = pkgs.callPackage ../packages/vivaldi-settings.nix { };

  desktopEntry =
    {
      id,
      label,
      source,
    }:
    pkgs.runCommand "generic-desktop-${id}" { } ''
      sed -e '/^Name\[/d' -e '/^GenericName\[/d' ${source} > $out
      sed -i '1,/^Name=/{s/^Name=.*/Name=${label}/}' $out
      sed -i '1,/^GenericName=/{s/^GenericName=.*/GenericName=${label}/}' $out
    '';
in
{
  imports = [ ./home-common.nix ];

  programs.neovim = {
    enable = true;
    defaultEditor = true;
    extraPackages = with pkgs; [
      bash-language-server
      fd
      lua-language-server
      nixd
      ripgrep
      vscode-json-languageserver
      vtsls
    ];
    initLua = ''
      require("config.options")
      require("config.plugins")
      require("config.lsp")
      require("config.keymaps")
    '';
    plugins = with pkgs.vimPlugins; [
      blink-cmp
      gitsigns-nvim
      lualine-nvim
      mini-surround
      nvim-autopairs
      nvim-lspconfig
      nvim-treesitter.withAllGrammars
      nvim-web-devicons
      oil-nvim
      plenary-nvim
      telescope-nvim
      vim-fugitive
      which-key-nvim
    ];
  };

  programs.opencode = {
    enable = true;
    context = ../dotfiles/desktop/.config/opencode/AGENTS.md;
    package = pkgs.opencode;
    settings = {
      model = "deepseek/deepseek-flash";
      providers.deepseek.settings.apiKey = "{file:~/.local/share/opencode/deepseek-token}";
    };
  };

  xdg.userDirs = {
    enable = true;
    createDirectories = true;
    setSessionVariables = true;
    desktop = null;
    documents = null;
    download = "${config.home.homeDirectory}/downloads";
    music = null;
    pictures = "${config.home.homeDirectory}/pictures";
    projects = null;
    publicShare = null;
    templates = null;
    videos = "${config.home.homeDirectory}/videos";
    extraConfig.SCREENSHOTS = "${config.home.homeDirectory}/pictures/screenshots";
  };

  home.activation = {
    sshDirectory = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      run mkdir -p "$HOME/.ssh"
      run chmod 700 "$HOME/.ssh"
    '';

    vivaldiPreferences = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      run ${pkgs.bun}/bin/bun ${vivaldiSettings}/lib/scripts/vivaldi-settings.ts
    '';
  };

  home.file = {
    ".local/bin/waybar-primary" = {
      executable = true;
      source = ../dotfiles/desktop/.local/bin/waybar-primary;
    };
    ".ssh/config".source = ../dotfiles/desktop/.ssh/config;
  };
  home.sessionVariables.SSH_AUTH_SOCK = "${config.home.homeDirectory}/.1password/agent.sock";

  services.hyprpolkitagent.enable = true;

  home.pointerCursor = {
    enable = true;
    gtk.enable = true;
    name = "Yaru";
    package = pkgs.yaru-theme;
    size = 24;
  };

  gtk = {
    enable = true;
    colorScheme = "dark";
    font = {
      name = "Nunito";
      size = 11;
    };
    gtk3.theme = {
      name = "Yaru-sage-dark";
      package = pkgs.yaru-theme;
    };
    iconTheme = {
      name = "Yaru-sage-dark";
      package = pkgs.yaru-theme;
    };
  };

  xdg.dataFile = {
    "applications/com.mitchellh.ghostty.desktop".source = desktopEntry {
      id = "com.mitchellh.ghostty.desktop";
      label = "Terminal";
      source = "${pkgs.ghostty}/share/applications/com.mitchellh.ghostty.desktop";
    };
    "applications/com.onepassword.OnePassword.desktop".source = desktopEntry {
      id = "com.onepassword.OnePassword.desktop";
      label = "Passwords";
      source = "${pkgs._1password-gui}/share/applications/com.onepassword.OnePassword.desktop";
    };
    "applications/com.saivert.pwvucontrol.desktop".source = desktopEntry {
      id = "com.saivert.pwvucontrol.desktop";
      label = "Sound";
      source = "${pkgs.pwvucontrol}/share/applications/com.saivert.pwvucontrol.desktop";
    };

    "applications/io.github.kaii_lb.Overskride.desktop".source = desktopEntry {
      id = "io.github.kaii_lb.Overskride.desktop";
      label = "Bluetooth";
      source = "${pkgs.overskride}/share/applications/io.github.kaii_lb.Overskride.desktop";
    };
    "applications/io.github.seadve.Kooha.desktop".source = desktopEntry {
      id = "io.github.seadve.Kooha.desktop";
      label = "Recorder";
      source = "${pkgs.kooha}/share/applications/io.github.seadve.Kooha.desktop";
    };
    "applications/nm-connection-editor.desktop".source = desktopEntry {
      id = "nm-connection-editor.desktop";
      label = "Network";
      source = "${pkgs.networkmanagerapplet}/share/applications/nm-connection-editor.desktop";
    };
    "applications/nvim.desktop".text = ''
      [Desktop Entry]
      Type=Application
      Name=Editor
      GenericName=Editor
      Exec=ghostty -e nvim %F
      Icon=nvim
      Terminal=false
      Categories=Utility;TextEditor;
    '';
    "applications/restart.desktop".text = ''
      [Desktop Entry]
      Type=Application
      Name=Restart
      Exec=systemctl reboot
    '';
    "applications/shutdown.desktop".text = ''
      [Desktop Entry]
      Type=Application
      Name=Shut down
      Exec=systemctl poweroff
    '';

    "applications/thunar-bulk-rename.desktop".text = ''
      [Desktop Entry]
      Hidden=true
    '';
    "applications/thunar-settings.desktop".text = ''
      [Desktop Entry]
      Hidden=true
    '';
    "applications/thunar.desktop".source = desktopEntry {
      id = "thunar.desktop";
      label = "Files";
      source = "${pkgs.thunar}/share/applications/thunar.desktop";
    };
    "applications/vivaldi-stable.desktop".source = desktopEntry {
      id = "vivaldi-stable.desktop";
      label = "Browser";
      source = "${pkgs.vivaldi}/share/applications/vivaldi-stable.desktop";
    };
    "backgrounds/horizontal-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/horizontal-wallpaper.jpeg;
    "backgrounds/vertical-wallpaper.jpeg".source =
      ../dotfiles/desktop/.local/share/backgrounds/vertical-wallpaper.jpeg;
  };

  xdg.configFile = {
    "fuzzel/fuzzel.ini".source = ../dotfiles/desktop/.config/fuzzel/fuzzel.ini;
    "ghostty/config".source = ../dotfiles/desktop/.config/ghostty/config;
    "hypr/hypridle.conf".source = ../dotfiles/desktop/.config/hypr/hypridle.conf;
    "hypr/hyprland.lua".source = ../dotfiles/desktop/.config/hypr/hyprland.lua;
    "hypr/hyprlock.conf".source = ../dotfiles/desktop/.config/hypr/hyprlock.conf;
    "hypr/hyprpaper.conf".source = ../dotfiles/desktop/.config/hypr/hyprpaper.conf;
    "hypr/hyprsunset.conf".source = ../dotfiles/desktop/.config/hypr/hyprsunset.conf;
    "mako/config".source = ../dotfiles/desktop/.config/mako/config;
    "waybar/config.json".source = ../dotfiles/desktop/.config/waybar/config.json;
    "waybar/style.css".source = ../dotfiles/desktop/.config/waybar/style.css;
    "nvim/lua/config/keymaps.lua".source = ../dotfiles/desktop/.config/nvim/lua/config/keymaps.lua;
    "nvim/lua/config/lsp.lua".source = ../dotfiles/desktop/.config/nvim/lua/config/lsp.lua;
    "nvim/lua/config/options.lua".source = ../dotfiles/desktop/.config/nvim/lua/config/options.lua;
    "nvim/lua/config/plugins.lua".source = ../dotfiles/desktop/.config/nvim/lua/config/plugins.lua;
  };

  xdg.mimeApps = {
    enable = true;
    defaultApplications = {
      "application/pdf" = "vivaldi-stable.desktop";
      "image/*" = "vivaldi-stable.desktop";
      "inode/directory" = "thunar.desktop";
    };
  };
}

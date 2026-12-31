require("gitsigns").setup()

require("oil").setup({
    columns = { "icon" },
    view_options = { show_hidden = true },
})

require("lualine").setup({
    options = { theme = "auto" },
})

require("which-key").setup()

require("nvim-autopairs").setup()

require("mini.surround").setup()

require("telescope").setup()

require("blink.cmp").setup({
    keymap = { preset = "default" },
    appearance = { nerd_font_variant = "mono" },
    completion = { documentation = { auto_show = true } },
    fuzzy = { implementation = "lua" },
    sources = { default = { "lsp", "path", "buffer" } },
    signature = { enabled = true },
})

vim.api.nvim_create_autocmd("FileType", {
    group = vim.api.nvim_create_augroup("treesitter-highlight", { clear = true }),
    callback = function()
        pcall(vim.treesitter.start)
    end,
})

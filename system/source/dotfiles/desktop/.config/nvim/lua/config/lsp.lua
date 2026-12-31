vim.diagnostic.config({
    virtual_text = true,
    severity_sort = true,
    float = { border = "rounded" },
})

vim.api.nvim_create_autocmd("LspAttach", {
    group = vim.api.nvim_create_augroup("lsp-attach", { clear = true }),
    callback = function(event)
        local map = function(lhs, rhs, desc)
            vim.keymap.set("n", lhs, rhs, { buffer = event.buf, desc = desc })
        end

        map("gd", vim.lsp.buf.definition, "Go to definition")
        map("<leader>fm", function()
            vim.lsp.buf.format({ async = true })
        end, "Format buffer")
    end,
})

vim.lsp.enable({
    "bashls",
    "jsonls",
    "lua_ls",
    "nixd",
    "vtsls",
})

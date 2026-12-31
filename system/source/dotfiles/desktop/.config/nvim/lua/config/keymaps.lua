local map = vim.keymap.set

map("n", "<leader>e", "<cmd>Oil<cr>", { desc = "Open file explorer" })
map("n", "-", "<cmd>Oil<cr>", { desc = "Open parent directory" })

local telescope = require("telescope.builtin")
map("n", "<leader>ff", telescope.find_files, { desc = "Find files" })
map("n", "<leader>fg", telescope.live_grep, { desc = "Search in files" })
map("n", "<leader>fb", telescope.buffers, { desc = "List buffers" })
map("n", "<leader>fh", telescope.help_tags, { desc = "Search help" })

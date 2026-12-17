"""Windows source jumps with a simulated VS Code CLI and desktop."""
import os
import subprocess
import unittest
from unittest.mock import patch, call

from tools import source_jump_hook as jump

if os.name == "nt":
    from tools import vscode_window as win


@unittest.skipUnless(os.name == "nt", "Windows desktop integration")
class VSCodeWindowTests(unittest.TestCase):
    def setUp(self):
        self.user = self.enterContext(patch.object(win, "_user"))
        self.user.GetForegroundWindow.return_value = 100
        self.user.IsIconic.return_value = False
        self.windows = self.enterContext(patch.object(win, "_windows"))
        self.windows.return_value = {1: "L09.md - notes - Visual Studio Code",
                                     2: "other.py - project - Visual Studio Code"}
        self.enterContext(patch.object(win.time, "sleep"))
        self.enterContext(patch.object(jump, "_find_vscode_command", return_value="code.cmd"))
        self.run_cli = self.enterContext(patch.object(jump.subprocess, "run"))
        self.run_cli.return_value = subprocess.CompletedProcess([], 0)

    def test_background_window_keeps_size_and_goto(self):
        opened, _ = jump._open_in_vscode("D:/my notes/離散/L09.md", 12, 8)
        self.assertTrue(opened)
        self.run_cli.assert_called_once()
        self.assertEqual(self.run_cli.call_args.args[0],
                         ["code.cmd", "--reuse-window", "--goto", "D:/my notes/離散/L09.md:12:8"])
        self.user.ShowWindowAsync.assert_not_called()
        self.user.SetForegroundWindow.assert_called_once_with(1)

    def test_minimized_window_restored_before_activation(self):
        self.user.IsIconic.return_value = True
        win.prepare_focus("L09.md")()
        self.user.assert_has_calls([call.ShowWindowAsync(1, 9), call.GetForegroundWindow(),
                                    call.SetForegroundWindow(1)])

    def test_delayed_title_update_wins_over_another_workspace_with_same_filename(self):
        before = self.windows.return_value
        self.windows.side_effect = [before, before, {**before, 2: "● L09.md - project - Visual Studio Code"}]
        win.prepare_focus("l09.md")()
        self.user.SetForegroundWindow.assert_called_once_with(2)

    def test_ambiguous_targets_and_user_switch_do_not_take_focus(self):
        self.windows.return_value[2] = "L09.md - project - Visual Studio Code"
        win.prepare_focus("L09.md")()
        focus = win.prepare_focus("other.md")
        self.windows.return_value = {1: "other.md - notes - Visual Studio Code"}
        self.user.GetForegroundWindow.return_value = 101
        focus()
        self.user.IsIconic.assert_not_called()
        self.user.SetForegroundWindow.assert_not_called()

    def test_foreground_denied_releases_input_queue_even_on_error(self):
        self.user.SetForegroundWindow.return_value = False
        self.user.GetWindowThreadProcessId.return_value = 42
        self.user.BringWindowToTop.side_effect = OSError("window closed")
        with patch.object(win, "_kernel") as kernel:
            kernel.GetCurrentThreadId.return_value = 43
            opened, _ = jump._open_in_vscode("D:/L09.md", 12, 8)
        self.assertTrue(opened)
        self.run_cli.assert_called_once()
        self.user.BringWindowToTop.assert_called_once_with(1)
        self.assertEqual(self.user.AttachThreadInput.call_args_list,
                         [call(43, 42, True), call(43, 42, False)])

    def test_cli_failure_does_not_activate_any_window(self):
        self.run_cli.return_value = subprocess.CompletedProcess([], 1, stderr="failed")
        opened, message = jump._open_in_vscode("D:/L09.md", 12, 8)
        self.assertFalse(opened)
        self.assertIn("failed", message)
        self.user.IsIconic.assert_not_called()
        self.user.SetForegroundWindow.assert_not_called()

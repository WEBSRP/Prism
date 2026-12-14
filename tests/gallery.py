"""Exercise the installed Prism window without registering a Shell extension."""
import os
import subprocess
import sys
import time

import gi
gi.require_version('Atspi', '2.0')
from gi.repository import Atspi, Gio, GLib


def wait_for(find):
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        while GLib.MainContext.default().iteration(False):
            pass
        value = find()
        if value:
            return value
        time.sleep(0.1)
    raise AssertionError(f'Timed out waiting for {find.__name__}')


def walk(widget):
    yield widget
    for index in range(widget.get_child_count()):
        child = widget.get_child_at_index(index)
        if child:
            yield from walk(child)


def gallery_window():
    desktop = Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        for number in range(app.get_child_count()):
            window = app.get_child_at_index(number)
            if window.get_name() == 'Prism' and window.get_state_set().contains(Atspi.StateType.SHOWING):
                return window


def named(root, name):
    return next((widget for widget in walk(root) if widget.get_name() == name), None)


def click_in_virtual_display(widget):
    # Xvfb places the only toplevel at the origin. GTK exposes the true
    # widget offset via window coordinates on this test display.
    rect = widget.get_extents(Atspi.CoordType.WINDOW)
    assert rect.width > 0 and rect.height > 0
    assert Atspi.generate_mouse_event(rect.x + rect.width // 2, rect.y + rect.height // 2, 'b1c')


if len(sys.argv) != 2 or os.environ.get('XDG_RUNTIME_DIR') != os.path.join(sys.argv[1], 'run'):
    raise SystemExit('Run scripts/test-gallery.sh to start a private display and settings directory')

app_id = 'local.widgetkit.Prism'
directory = os.path.join(os.environ['XDG_DATA_HOME'], 'gnome-shell/extensions/prism@local.widgetkit/schemas')
source = Gio.SettingsSchemaSource.new_from_directory(directory, Gio.SettingsSchemaSource.get_default(), False)
settings = Gio.Settings.new_full(source.lookup('org.gnome.shell.extensions.prism', False), None, None)
subprocess.run(['gtk4-launch', app_id], check=True, timeout=8)
window = wait_for(gallery_window)
subprocess.run(['gtk4-launch', app_id], check=True, timeout=8)
assert window.get_application().get_child_count() == 1
assert named(window, 'Gallery')
wait_for(lambda: named(window, 'GNOME Shell is unavailable. You can still add and customize widgets here.'))
add_music = wait_for(lambda: named(window, 'Add Music'))
saved = settings.get_string('layout')
assert saved == ''
click_in_virtual_display(add_music)
wait_for(lambda: named(window, 'Music widget already exists'))
assert settings.get_string('layout') == saved
for index in range(window.get_n_actions()):
    if window.get_action_name(index) == 'window.close':
        assert window.do_action(index)
        break
else:
    raise AssertionError('Gallery has no close action')
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
wait_for(lambda: not bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
                                    'NameHasOwner', GLib.Variant('(s)', (app_id,)), None,
                                    Gio.DBusCallFlags.NONE, 1000, None).unpack()[0])
print('PASS installed gallery showed the duplicate warning, kept the saved layout and exited on close')
